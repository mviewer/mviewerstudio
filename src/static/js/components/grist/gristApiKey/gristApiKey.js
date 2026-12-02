import {
  createGristApiError,
  fetchWithApiError,
  readGristResponse,
} from "../../../utils/grist/apiError.js";
/**
 * Simple Grist API key form block.
 *
 * Usage:
 * `const block = new mv.components.grist.gristApiKey();`
 * `target.appendChild(block.render());`
 * Pass `idPrefix` in the third constructor argument when several instances
 * are rendered on the same page.
 *
 * This component use :
 *  - https://support.getgrist.com/rest-api/
 *
 */
import { getUserOrgs } from "../../../utils/grist/requests.js";
import Tooltip from "../../tooltip/tooltip.js";

const GRIST_API_KEY_SESSION_STORAGE_KEY = "mviewerstudio.grist.apiKey";

const readStoredGristApiKey = () => {
  try {
    return window.sessionStorage.getItem(GRIST_API_KEY_SESSION_STORAGE_KEY) || "";
  } catch (error) {
    console.warn("Unable to read Grist API key from sessionStorage:", error);
    return "";
  }
};

const storeGristApiKey = (apiKey) => {
  try {
    window.sessionStorage.setItem(GRIST_API_KEY_SESSION_STORAGE_KEY, apiKey);
  } catch (error) {
    console.warn("Unable to store Grist API key in sessionStorage:", error);
  }
};

const clearStoredGristApiKey = () => {
  try {
    window.sessionStorage.removeItem(GRIST_API_KEY_SESSION_STORAGE_KEY);
  } catch (error) {
    console.warn("Unable to clear Grist API key from sessionStorage:", error);
  }
};

/**
 * @param {string} gristInstanceUrl API base URL, including a configured proxy.
 * @param {string} gristPublicInstanceUrl Public instance URL from grist.instance_url.
 * @param {Object} options Form identifiers and validation callbacks.
 */
const GristApiKey = function (
  gristInstanceUrl = "/grist",
  gristPublicInstanceUrl = gristInstanceUrl,
  options = {}
) {
  this.gristInstanceUrl = gristInstanceUrl;
  this.gristApiKeyHelpUrl = `${gristPublicInstanceUrl.replace(/\/+$/, "")}/account/developer`;
  this.gristApiKeyUrl = this.gristInstanceUrl + "/api/profile/apikey";
  this.alertTimeout = null;
  this.onValidApiKey = options.onValidApiKey || function () {};
  this.onInvalidApiKey = options.onInvalidApiKey || function () {};
  this.idPrefix = options.idPrefix || "grist-api-key";

  this.element = document.createElement("div");
  this.element.className = "grist-api-key";
};

/**
 * Fetch grist api KEY from Grist rest API :
 * https://grist.numerique.gouv.fr/api/profile/apikey
 *
 *
 *
 * Only if user is logged in and has a valid session (via ProConnect)
 */
GristApiKey.prototype.fetchKeyFromGristAPI = function () {
  return fetchWithApiError(this.gristApiKeyUrl, {
    method: "GET",
    credentials: "include",
    headers: {
      Accept: "text/plain",
    },
  }).then(async (response) => {
    return readGristResponse(response, "text");
  });
};

GristApiKey.prototype.loadApiKey = function () {
  const input = this.element.querySelector(`#${this.idPrefix}-input`);

  if (!input) {
    return;
  }

  const storedApiKey = readStoredGristApiKey();
  if (storedApiKey) {
    input.value = storedApiKey;
    input.readOnly = false;
    this.validateApiKey();
    return;
  }

  this.fetchKeyFromGristAPI()
    .then(async (data) => {
      const apiKey = data.trim();
      if (!apiKey) {
        throw await createGristApiError(new Error("Empty Grist API key"));
      }
      input.value = apiKey;
      input.readOnly = true;
      this.validateApiKey();
    })
    .catch((error) => {
      this.onInvalidApiKey();
      input.readOnly = false;
      input.focus();
      this.showAlert(
        "warning",
        error.message || mviewer.tr("grist.api_key.auto_fetch_failed")
      );
      console.warn("Error fetching Grist API key:", error);
    });
};

GristApiKey.prototype.showAlert = function (type, message, autoHide = false) {
  const alert = this.element.querySelector(`#${this.idPrefix}-alert`);

  if (!alert) {
    return;
  }

  clearTimeout(this.alertTimeout);
  alert.className = `grist-api-key-status grist-api-key-status-${type}`;
  alert.textContent = message;

  if (autoHide) {
    this.alertTimeout = window.setTimeout(() => {
      this.showAlert("muted", mviewer.tr("grist.api_key.unverified"));
    }, 10000);
  }
};

GristApiKey.prototype.toggleApiKeyVisibility = function () {
  const input = this.element.querySelector(`#${this.idPrefix}-input`);
  const button = this.element.querySelector("[data-grist-api-key-toggle]");

  if (!input || !button) {
    return;
  }

  const icon = button.querySelector("i");
  if (!icon) {
    return;
  }

  const isHidden = input.type === "password";

  if (isHidden) {
    input.type = "text";
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", mviewer.tr("grist.api_key.hide"));
    icon.className = "ri-eye-off-line";
    return;
  }

  input.type = "password";
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-label", mviewer.tr("grist.api_key.show"));
  icon.className = "ri-eye-line";
};

GristApiKey.prototype.validateApiKey = function () {
  const input = this.element.querySelector(`#${this.idPrefix}-input`);
  const button = this.element.querySelector(`#${this.idPrefix}-validate`);

  if (!input) {
    return;
  }

  const apiKey = input.value.trim();

  if (!apiKey) {
    clearStoredGristApiKey();
    this.showAlert("warning", mviewer.tr("grist.api_key.required"));
    this.onInvalidApiKey();
    if (input) {
      input.focus();
    }
    return;
  }

  if (button) {
    button.disabled = true;
  }

  getUserOrgs(this.gristInstanceUrl, apiKey)
    .then(() => {
      this.showAlert("success", mviewer.tr("grist.api_key.valid"));
      storeGristApiKey(apiKey);
      this.onValidApiKey(apiKey);
      alertCustom(mviewer.tr("grist.api_key.validated"), "success");
    })
    .catch((error) => {
      clearStoredGristApiKey();
      this.onInvalidApiKey();
      this.showAlert("danger", error.message || mviewer.tr("grist.api_key.invalid"));
      console.error("Error validating Grist API key:", error);
    })
    .finally(() => {
      if (button) {
        button.disabled = false;
      }
    });
};

/**
 * Get Grist API key from grist-api-key-input input field.
 * @returns {string} Grist API key.
 */
const getGristApiKey = () => {
  const input = document.getElementById("grist-api-key-input");
  if (!input) {
    return readStoredGristApiKey();
  }

  return input.value;
};

GristApiKey.prototype.render = function () {
  this.element.innerHTML = `
    <div class="grist-api-key-header">
      <div class="d-flex align-items-center gap-2" data-grist-api-key-title>
        <label class="grist-api-key-label" for="${this.idPrefix}-input">
          ${mviewer.tr("grist.api_key.label")}
        </label>
      </div>
      <a href="${this.gristApiKeyHelpUrl}" target="_blank" rel="noopener noreferrer" class="grist-api-key-help">${mviewer.tr("grist.api_key.help")} <i class="ri-external-link-line" aria-hidden="true"></i></a>
    </div>
    <div class="grist-api-key-row">
      <div class="grist-api-key-field">
        <i class="ri-key-2-line grist-api-key-field-icon" aria-hidden="true"></i>
        <input
          id="${this.idPrefix}-input"
          type="password"
          class="form-control grist-api-key-input"
          placeholder="${mviewer.tr("grist.api_key.placeholder")}"
          value=""
          autocomplete="off"
          spellcheck="false"
          readonly
        >
        <button
          type="button"
          class="grist-api-key-toggle"
          data-grist-api-key-toggle
          aria-label="${mviewer.tr("grist.api_key.show")}"
          aria-pressed="false"
        >
          <i class="ri-eye-line" aria-hidden="true"></i>
        </button>
      </div>
      <button
        type="button"
        id="${this.idPrefix}-validate"
        class="btn grist-api-key-validate-btn"
      >
        ${mviewer.tr("grist.api_key.validate")}
      </button>
    </div>
    <p
      id="${this.idPrefix}-alert"
      class="grist-api-key-status grist-api-key-status-muted"
      role="status"
    >
      ${mviewer.tr("grist.api_key.unverified")}
    </p>
  `;

  new Tooltip({
    message: mviewer.tr("grist.api_key.tooltip"),
  }).appendTo(this.element.querySelector("[data-grist-api-key-title]"));

  this.loadApiKey();

  const validateButton = this.element.querySelector(`#${this.idPrefix}-validate`);
  const input = this.element.querySelector(`#${this.idPrefix}-input`);
  const toggleButton = this.element.querySelector("[data-grist-api-key-toggle]");

  if (validateButton) {
    validateButton.addEventListener("click", () => this.validateApiKey());
  }

  if (input) {
    input.addEventListener("input", () => {
      clearStoredGristApiKey();
      this.showAlert("muted", mviewer.tr("grist.api_key.unverified"));
      this.onInvalidApiKey();
    });
  }

  if (toggleButton) {
    toggleButton.addEventListener("click", () => this.toggleApiKeyVisibility());
  }

  return this.element;
};

export default GristApiKey;
