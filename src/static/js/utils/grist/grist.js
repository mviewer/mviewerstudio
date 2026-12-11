import {
  getActiveGristLocationSwitchId,
  getGristAddressFields,
  initGristLocationProjection,
  renderGristLocationArea,
  setGristLocationFields,
  setGristLocationSwitches,
} from "./locationModeManagement.js";
import { runGristAddressGeocoding } from "./geocoding.js";
import { runGristCoordinatesCheck } from "./coordinates.js";
import {
  getGristWizardContentSteps,
  initGristWizard,
  setGristWizardStep,
} from "./wizard.js";
import { getSelectedReferentialConfig, runGristRefGeoJoin } from "./refGeo.js";
import {
  GRIST_AUTH_CONTAINER_ID,
  GRIST_DATA_CONTAINER_ID,
  GRIST_LOCATION_SWITCH_IDS,
  GRIST_LOCATION_TARGET_IDS,
  GRIST_MODAL_ID,
  GRIST_RESULT_CONTAINER_ID,
  GRIST_TAB_TARGET,
  GRIST_WIZARD_BACK_BUTTON_ID,
  GRIST_WIZARD_NEXT_BUTTON_ID,
} from "./const.js";

// Instance kept for the lifetime of the modal. It stores the selected table or
// the file to send during the next wizard steps.
let activeImportGristArea = null;

/**
 * Return the table currently localized in the Grist wizard.
 *
 * @returns {Object|null} Selected or imported Grist table.
 */
const getActiveGristTargetTable = () => {
  if (!activeImportGristArea) {
    return null;
  }

  const table = activeImportGristArea.getTargetTable();
  if (!table) return null;
  const referential = activeImportGristArea.referential;
  if (!referential) {
    return {
      ...table,
      xfield: activeImportGristArea.xField,
      yfield: activeImportGristArea.yField,
    };
  }
  return {
    ...table,
    joinReferential: referential.layer_name,
    joinMatchingField: activeImportGristArea.matchingField,
    joinGeometryField: activeImportGristArea.geometryField,
    joinCentroidField: activeImportGristArea.centroidField,
    xfield: activeImportGristArea.xField,
    yfield: activeImportGristArea.yField,
    srs: referential.srs,
  };
};

const getGristComponent = (componentName) => {
  if (!mv.components || !mv.components.grist) {
    return null;
  }

  return mv.components.grist[componentName];
};

const disableWizardButton = (buttonId) => {
  const button = document.getElementById(buttonId);

  if (button) {
    button.classList.add("d-none");
  }
};

const getCurrentWizardStep = () => {
  const nextButton = document.getElementById(GRIST_WIZARD_NEXT_BUTTON_ID);

  if (!nextButton) {
    return 1;
  }

  return nextButton.dataset.step || 1;
};

/**
 * Return whether the selected Grist table already contains the geometry field.
 *
 * @returns {Promise<boolean>} True when the field exists.
 */
const hasGristGeometryField = async () => {
  if (!activeImportGristArea) {
    return false;
  }

  try {
    const sourceData = await activeImportGristArea.getSourceData();

    const referential = getSelectedReferentialConfig();
    if (!referential) return false;
    let outputFields = [referential.geometry_field_name];
    if (referential.x_field_name || referential.y_field_name) {
      outputFields = [referential.x_field_name, referential.y_field_name];
    }
    return outputFields.some((field) => field && sourceData.fields.includes(field));
  } catch (error) {
    alertCustom(error.message, "danger");
    return false;
  }
};

/**
 * Ask permission to overwrite the geometry field before the referential join.
 *
 * @param {HTMLButtonElement} nextButton Wizard next button.
 * @returns {void}
 */
const confirmGristGeometryOverwrite = (nextButton) => {
  const resultContainer = document.getElementById(GRIST_RESULT_CONTAINER_ID);
  const ConfirmAction = getGristComponent("confirmAction");

  if (!resultContainer || !ConfirmAction) {
    runGristRefGeoJoin({
      importGristArea: activeImportGristArea,
      setWizardStep: setGristWizardStep,
      triggerButton: nextButton,
    });
    return;
  }

  setGristWizardStep(4);
  resultContainer.replaceChildren(
    new ConfirmAction({
      message: mviewer.tr("grist.confirm.geometry_overwrite"),
      color: "warning",
      onYes: () =>
        runGristRefGeoJoin({
          importGristArea: activeImportGristArea,
          setWizardStep: setGristWizardStep,
          triggerButton: nextButton,
        }),
      onNo: () => {
        resultContainer.replaceChildren();
        setGristWizardStep(3);
        nextButton.disabled = false;
      },
    }).render()
  );
};

/**
 * Clear the current result content before returning to localization.
 *
 * @param {string} currentStep Active wizard step.
 * @returns {void}
 */
const clearGristCurrentStep = (currentStep) => {
  if (currentStep !== "4") {
    return;
  }

  const resultContainer = document.getElementById(GRIST_RESULT_CONTAINER_ID);
  if (resultContainer) {
    resultContainer.replaceChildren();
  }
};

/**
 * Refresh the location fields from the current Grist table.
 *
 * @returns {Promise<void>}
 */
const refreshGristLocationFields = async () => {
  if (!activeImportGristArea) {
    throw new Error(mviewer.tr("grist.import.table_required"));
  }

  const sourceData = await activeImportGristArea.getSourceData();

  setGristLocationFields(sourceData.fields);
};

/**
 * Render the Grist table refresh action in the localization step.
 *
 * @returns {void}
 */
const initGristLocationRefreshButton = () => {
  const container = document.getElementById("newlayer-grist-location-preview");
  const RefreshGristDataBtn = getGristComponent("refreshGristDataBtn");

  if (!container || !RefreshGristDataBtn) {
    return;
  }

  container.replaceChildren(
    new RefreshGristDataBtn({ onRefresh: refreshGristLocationFields }).render()
  );
};

/**
 * Render the Grist localization mode switches.
 *
 * Only one switch can be active at a time. If the current active switch is
 * toggled off, it is immediately re-enabled to keep one selected mode.
 *
 * @returns {void}
 */
const initGristLocationSwitches = () => {
  let Switch = null;

  if (mv.components) {
    Switch = mv.components.switch;
  }
  if (!Switch) {
    return;
  }

  const switchConfigs = [
    {
      targetId: GRIST_LOCATION_TARGET_IDS.address,
      id: GRIST_LOCATION_SWITCH_IDS.address,
      label: mviewer.tr("modal.layer.grist.mode.address.title"),
      description: mviewer.tr("modal.layer.grist.mode.address.description"),
      tooltip: mviewer.tr("modal.layer.grist.mode.address.tooltip"),
      checked: true,
    },
    {
      targetId: GRIST_LOCATION_TARGET_IDS.ref,
      id: GRIST_LOCATION_SWITCH_IDS.ref,
      label: mviewer.tr("modal.layer.grist.mode.referential.title"),
      description: mviewer.tr("modal.layer.grist.mode.referential.description"),
      tooltip: mviewer.tr("modal.layer.grist.mode.referential.tooltip"),
      checked: false,
    },
    {
      targetId: GRIST_LOCATION_TARGET_IDS.xy,
      id: GRIST_LOCATION_SWITCH_IDS.xy,
      label: mviewer.tr("modal.layer.grist.mode.coordinates.title"),
      description: mviewer.tr("modal.layer.grist.mode.coordinates.description"),
      tooltip: mviewer.tr("modal.layer.grist.mode.coordinates.tooltip"),
      checked: false,
    },
  ];
  const switches = [];
  setGristLocationSwitches(switches);
  initGristLocationProjection();
  initGristLocationRefreshButton();

  // Only one localization mode can be active. Re-enabling the last selected
  // switch prevents the localization form from disappearing entirely.
  const selectOnly = (activeSwitch) => {
    if (!activeSwitch.getChecked()) {
      activeSwitch.setChecked(true);
    }

    switches.forEach((switchItem) => {
      switchItem.setChecked(switchItem === activeSwitch);
    });
    renderGristLocationArea(activeSwitch.id);
  };

  switchConfigs.forEach((config) => {
    const target = document.getElementById(config.targetId);
    if (!target) {
      return;
    }

    target.replaceChildren();
    const switchItem = new Switch({
      id: config.id,
      name: "newlayer-grist-location-mode",
      label: config.label,
      description: config.description,
      tooltip: config.tooltip,
      checked: config.checked,
      onChange: (checked, currentSwitch) => {
        if (checked || switches.every((item) => !item.getChecked())) {
          selectOnly(currentSwitch);
        }
      },
    });
    switches.push(switchItem);
    target.appendChild(switchItem.render());
  });

  const activeSwitch = switches.find((switchItem) => switchItem.getChecked());
  if (activeSwitch) {
    renderGristLocationArea(activeSwitch.id);
  }
};

/**
 * Render the Grist data import area and show step 2 after API key validation.
 *
 * @param {string} apiKey Valid Grist API key used by import components.
 * @returns {void}
 */
const initGristImportArea = (apiKey) => {
  const gristDataContainer = document.getElementById(GRIST_DATA_CONTAINER_ID);
  const ImportGristArea = getGristComponent("importGristArea");

  if (!gristDataContainer || !ImportGristArea) {
    return;
  }

  gristDataContainer.replaceChildren();
  const importGristArea = new ImportGristArea({
    apiKey,
    onColumnsChange: setGristLocationFields,
    onFileChange: (file, readResult) => {
      if (readResult) {
        return;
      }

      const resultContainer = document.getElementById(GRIST_RESULT_CONTAINER_ID);
      if (resultContainer) {
        resultContainer.replaceChildren();
      }
      initGristLocationSwitches();
      setGristWizardStep(2);
    },
  });
  activeImportGristArea = importGristArea;
  gristDataContainer.appendChild(importGristArea.render());
  mv.utils.grist.validation.disableGristWizardNextButton();
  const nextButton = document.getElementById(GRIST_WIZARD_NEXT_BUTTON_ID);
  if (nextButton) {
    nextButton.dataset.apiKeyReady = "true";
    const previousRefreshButton = nextButton.parentElement.querySelector(
      "[data-refresh-grist-lists]"
    );
    if (previousRefreshButton) {
      previousRefreshButton.remove();
    }
    nextButton.insertAdjacentElement("afterend", importGristArea.refreshButton.render());
  }
  setGristWizardStep(2);
};

/**
 * Clear the Grist data import area and mark the API key step as not ready.
 *
 * @returns {void}
 */
const hideGristImportArea = () => {
  const gristDataContainer = document.getElementById(GRIST_DATA_CONTAINER_ID);

  mv.utils.grist.validation.disableSelectLayersButton();

  if (!gristDataContainer) {
    return;
  }

  gristDataContainer.replaceChildren();
  activeImportGristArea = null;
  setGristLocationFields([]);
  const nextButton = document.getElementById(GRIST_WIZARD_NEXT_BUTTON_ID);
  if (nextButton) {
    nextButton.dataset.apiKeyReady = "false";
  }
  mv.utils.grist.validation.disableGristWizardNextButton();
  setGristWizardStep(1);
};

/**
 * Render the Grist API key form and wire validation callbacks.
 *
 * @param {Object} [config] Application configuration.
 * @param {Object} [config.grist] Grist configuration.
 * @param {string} [config.grist.api_url] Grist API endpoint.
 * @param {string} [config.grist.instance_url] Grist instance endpoint fallback.
 * @returns {void}
 */
const initGristApiKey = (config) => {
  const gristAuthContainer = document.getElementById(GRIST_AUTH_CONTAINER_ID);
  const GristApiKey = getGristComponent("gristApiKey");
  let gristConfig = {};

  if (config && config.grist) {
    gristConfig = config.grist;
  }

  if (!gristAuthContainer || !GristApiKey) {
    return;
  }

  gristAuthContainer.replaceChildren();
  const gristApiKey = new GristApiKey(
    gristConfig.api_url || gristConfig.instance_url,
    gristConfig.instance_url,
    {
      onValidApiKey: initGristImportArea,
      onInvalidApiKey: hideGristImportArea,
    }
  );
  gristAuthContainer.appendChild(gristApiKey.render());
};

/**
 * Initialize all Grist-specific content inside the "new layer" modal.
 *
 * @param {Object} [config] Application configuration used by the API key form.
 * @returns {void}
 */
const initGristNewLayerModal = (config) => {
  initGristWizard((step) => {
    const backButton = document.getElementById(GRIST_WIZARD_BACK_BUTTON_ID);
    const currentStep = parseInt(backButton.dataset.step, 10);
    for (let previousStep = currentStep; previousStep > step; previousStep--) {
      backButton.click();
    }
  });
  setGristLocationFields([]);
  initGristLocationSwitches();
  hideGristImportArea();
  initGristApiKey(config);
};

/**
 * Bind Grist-specific modal events once.
 *
 * Handles modal initialization, tab visibility, and wizard navigation for the
 * Grist import tab.
 *
 * @param {HTMLElement|null} [modal=document.getElementById(GRIST_MODAL_ID)]
 * Modal element that contains the Grist tab.
 * @param {Function} [getConfig] Function returning the current app config.
 * @returns {void}
 */
const bindNewLayerModalGrist = (
  modal = document.getElementById(GRIST_MODAL_ID),
  getConfig = () => {
    if (window._conf) {
      return window._conf;
    }

    if (typeof _conf !== "undefined") {
      return _conf;
    }

    return undefined;
  }
) => {
  if (!modal || modal.dataset.gristBound === "true") {
    return;
  }

  modal.dataset.gristBound = "true";

  modal.addEventListener("show.bs.modal", () => {
    // Each opening starts with a clean wizard and no previous selection.
    initGristNewLayerModal(getConfig());
  });

  modal.addEventListener("click", (event) => {
    const tab = event.target.closest('[data-bs-toggle="pill"]');
    const backButton = event.target.closest(`#${GRIST_WIZARD_BACK_BUTTON_ID}`);
    const nextButton = event.target.closest(`#${GRIST_WIZARD_NEXT_BUTTON_ID}`);

    if (tab) {
      if (tab.getAttribute("data-bs-target") !== GRIST_TAB_TARGET) {
        disableWizardButton(GRIST_WIZARD_BACK_BUTTON_ID);
        disableWizardButton(GRIST_WIZARD_NEXT_BUTTON_ID);
        return;
      }

      setGristWizardStep(getCurrentWizardStep());
    }

    if (backButton) {
      let previousStep = backButton.dataset.step || 1;
      clearGristCurrentStep(previousStep);
      previousStep--;
      setGristWizardStep(previousStep);
    }

    if (nextButton) {
      if (nextButton.disabled) {
        return;
      }

      let currentStep = nextButton.dataset.step || 1;

      if (currentStep === "2") {
        // The Data step can only be left after sending the file, when needed,
        // and reading back the created or selected table.
        nextButton.disabled = true;

        activeImportGristArea
          .prepareForLocationStep()
          .then(() => {
            alertCustom(mviewer.tr("grist.import.success"), "success");
            setGristWizardStep(3);
          })
          .catch((error) => {
            alertCustom(
              error.message || mviewer.tr("grist.import.prepare_failed"),
              "danger"
            );
            console.error("Error preparing Grist table:", error);
            nextButton.disabled = false;
          });
        return;
      }

      if (
        currentStep === "3" &&
        getActiveGristLocationSwitchId() === GRIST_LOCATION_SWITCH_IDS.address
      ) {
        // Geocoding processes addresses directly and displays its result.
        runGristAddressGeocoding({
          importGristArea: activeImportGristArea,
          getAddressFields: getGristAddressFields,
          setWizardStep: setGristWizardStep,
          triggerButton: nextButton,
        });
        return;
      }

      if (
        currentStep === "3" &&
        getActiveGristLocationSwitchId() === GRIST_LOCATION_SWITCH_IDS.ref
      ) {
        // An existing geometry column must be confirmed before it is overwritten.
        nextButton.disabled = true;
        hasGristGeometryField().then((hasGeometryField) => {
          if (hasGeometryField) {
            confirmGristGeometryOverwrite(nextButton);
            return;
          }

          runGristRefGeoJoin({
            importGristArea: activeImportGristArea,
            setWizardStep: setGristWizardStep,
            triggerButton: nextButton,
          });
        });
        return;
      }

      if (
        currentStep === "3" &&
        getActiveGristLocationSwitchId() === GRIST_LOCATION_SWITCH_IDS.xy
      ) {
        // Coordinates are checked before the result step is displayed.
        runGristCoordinatesCheck({
          importGristArea: activeImportGristArea,
          setWizardStep: setGristWizardStep,
        });
        return;
      }

      currentStep++;
      setGristWizardStep(currentStep);
    }
  });
};

export {
  bindNewLayerModalGrist,
  getActiveGristTargetTable,
  getGristWizardContentSteps,
  hideGristImportArea,
  initGristApiKey,
  initGristImportArea,
  initGristLocationSwitches,
  initGristNewLayerModal,
  initGristWizard,
  setGristWizardStep,
};
