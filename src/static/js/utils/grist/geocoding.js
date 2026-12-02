import { readGristResponse } from "./apiError.js";
import {
  BAN_GEOCODING_FIELDS,
  GRIST_LOCATION_SWITCH_IDS,
  GRIST_RESULT_CONTAINER_ID,
} from "./const.js";
import { updateSelectLayersButtonForLocalizedRows } from "./validation.js";
import {
  patchRecordsToTable,
  getTableColumns,
  postColumnsToTable,
  postCsvToBanGeocoding,
} from "./requests.js";
import { getGristConfig, getGristGeocodingConfig } from "./utils.js";
import GristResult, {
  createGristResultButton,
} from "../../components/grist/results/results.js";
import ConfirmAction from "../../components/grist/confirmAction/configmAction.js";

let activeGeocodingTotalRows = 0;

/**
 * Escape a value for CSV output.
 *
 * @param {*} value Cell value.
 * @returns {string} CSV-safe value.
 */
const getCsvValue = (value) => {
  let text = "";

  if (value || value === 0) {
    text = `${value}`;
  }

  if (!/[",\n\r;]/.test(text)) {
    return text;
  }

  return `"${text.replace(/"/g, '""')}"`;
};

const getRowFieldValue = (row, field, index) => {
  if (Array.isArray(row)) {
    return row[index];
  }

  return row[field];
};

/**
 * Convert row objects or arrays to CSV text using selected fields.
 *
 * @param {Array<Object|Array>} rows Source rows.
 * @param {string[]} fields Fields to include in the CSV.
 * @returns {string} CSV content.
 */
const rowsToCsv = (rows, fields) =>
  [
    fields.map(getCsvValue).join(","),
    ...rows.map((row) =>
      fields
        .map((field, index) => getCsvValue(getRowFieldValue(row, field, index)))
        .join(",")
    ),
  ].join("\n");

/**
 * Keep only the BAN geocoding result fields used by the UI and Grist update.
 *
 * @param {Object} row Parsed BAN CSV row.
 * @returns {Object} Simplified BAN geocoding row.
 */
const simplifyBanGeocodingRow = (row) =>
  BAN_GEOCODING_FIELDS.reduce((simplifiedRow, field) => {
    if (row && row[field] != null) {
      simplifiedRow[field] = row[field];
      return simplifiedRow;
    }

    simplifiedRow[field] = "";
    return simplifiedRow;
  }, {});

/**
 * Parse BAN CSV response rows.
 *
 * PapaParse is preferred when available because it correctly handles quoted CSV
 * values. The fallback parser covers simple comma-separated responses.
 *
 * @param {string} csvText CSV text returned by BAN.
 * @returns {Object[]} Parsed rows.
 */
const parseCsvRows = (csvText) => {
  if (window.Papa) {
    return Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
    }).data.map(simplifyBanGeocodingRow);
  }

  const [headerLine, ...lines] = csvText.trim().split(/\r?\n/);
  const headers = headerLine.split(",");

  return lines
    .map((line) =>
      line.split(",").reduce((row, value, index) => {
        row[headers[index]] = value;
        return row;
      }, {})
    )
    .map(simplifyBanGeocodingRow);
};

const getGeocodedValue = (row, field) => {
  if (!row) {
    return "";
  }

  if (!row[field] && row[field] !== 0) {
    return "";
  }

  return row[field];
};

/**
 * Check whether a BAN result has insufficient geocoding quality.
 *
 * @param {Object} row BAN result row.
 * @param {Object} gristConfig Geocoding control mode, accepted types and score threshold.
 * @returns {boolean} True when the type is not accepted or the score is insufficient.
 */
const isUngeocodedRow = (row, gristConfig) => {
  if (gristConfig.geocodingBanControlMode === "type") {
    return !gristConfig.geocodingBanControlType.includes(row.result_type);
  }

  if (!row.result_score) {
    return true;
  }

  const score = row.result_score.replace(",", ".");

  return !score || score < gristConfig.geocodingScoreThreshold;
};

/**
 * Build the display status from BAN geocoding results.
 *
 * @param {Object[]} rows Parsed BAN CSV rows.
 * @param {Object[]} [sourceRows=[]] Source rows to identify records needing correction.
 * @returns {{type: string, label: string, message: string, localizedRows: number, totalRows: number, ungeocodedRows: Object[]}} Result status.
 */
const getBanGeocodingStatus = (rows, sourceRows = []) => {
  const gristConfig = getGristConfig();
  const ungeocodedRows = [];

  rows.forEach((row, index) => {
    if (isUngeocodedRow(row, gristConfig)) {
      ungeocodedRows.push({
        ...sourceRows[index],
        result_type: row.result_type || "",
      });
    }
  });

  const localizedRows = rows.length - ungeocodedRows.length;

  if (localizedRows === 0) {
    return {
      type: "failure",
      label: mviewer.tr("grist.result.failure"),
      message: mviewer.tr("grist.geocoding.failure"),
      localizedRows: 0,
      totalRows: rows.length,
      ungeocodedRows,
    };
  }

  if (ungeocodedRows.length > 0) {
    return {
      type: "partial",
      label: mviewer.tr("grist.result.partial"),
      message: mviewer.tr("grist.geocoding.correct_rows"),
      localizedRows,
      totalRows: rows.length,
      ungeocodedRows,
    };
  }

  return {
    type: "success",
    label: mviewer.tr("grist.result.success"),
    message: "",
    localizedRows: rows.length,
    totalRows: rows.length,
    ungeocodedRows: [],
  };
};

/**
 * Parse a successful Grist API response as JSON.
 *
 * @param {Response} response Fetch response.
 * @returns {Promise<*>} Parsed JSON body.
 * @throws {Error} When the Grist API response is not successful.
 */
const readGristJson = async (response) => {
  return readGristResponse(response);
};

/**
 * Reuse confirmed coordinate columns or create a new numbered pair when declined.
 *
 * @param {Object} gristConfig Grist configuration.
 * @param {Object} sourceData Source table data.
 * @param {string} apiKey Grist API key.
 * @param {Function} confirmOverwrite Asks whether existing columns may be overwritten.
 * @returns {Promise<Object|null>} Actual column IDs, or null when confirmation cannot be shown.
 */
const ensureGristGeocodingColumns = async (
  gristConfig,
  sourceData,
  apiKey,
  confirmOverwrite
) => {
  const { columns } = await getTableColumns(
    gristConfig.apiUrl,
    sourceData.docId,
    sourceData.tableId,
    apiKey
  ).then(readGristJson);
  const columnIds = {};
  for (const name of ["longitude", "latitude"]) {
    const existing =
      columns.find((column) => column.id === name) ||
      columns.find((column) => column.fields.label === name) ||
      columns.find((column) => column.id.toLowerCase() === name) ||
      columns.find((column) => column.fields.label.toLowerCase() === name);
    if (existing) {
      columnIds[name] = existing.id;
    }
  }
  const existingColumns = Object.values(columnIds);
  const requestedIds = { longitude: "longitude", latitude: "latitude" };
  if (existingColumns.length) {
    const overwrite = await confirmOverwrite(existingColumns);
    if (overwrite === null) return null;
    if (!overwrite) {
      const occupiedNames = new Set(
        columns.flatMap((column) => [
          column.id.toLowerCase(),
          column.fields.label.toLowerCase(),
        ])
      );
      let suffix = 2;
      while (
        occupiedNames.has(`longitude${suffix}`) ||
        occupiedNames.has(`latitude${suffix}`)
      ) {
        suffix++;
      }
      for (const name of ["longitude", "latitude"]) {
        delete columnIds[name];
        requestedIds[name] = `${name}${suffix}`;
      }
    }
  }

  for (const name of ["longitude", "latitude"]) {
    if (columnIds[name]) continue;
    const created = await postColumnsToTable(
      gristConfig.apiUrl,
      sourceData.docId,
      sourceData.tableId,
      {
        columns: [
          {
            id: requestedIds[name],
            fields: { label: requestedIds[name] },
          },
        ],
      },
      apiKey
    ).then(readGristJson);
    const column = created.columns[0];
    if (!column || !column.id) {
      throw new Error(`Grist did not return an identifier for column ${name}.`);
    }
    columnIds[name] = column.id;
  }
  return columnIds;
};

/**
 * Update a Grist table with geocoded longitude and latitude values.
 *
 * @param {Object} sourceData Source table data and records.
 * @param {Object[]} geocodedRows BAN response rows.
 * @param {string} apiKey Grist API key.
 * @param {Object} columnIds Confirmed coordinate column IDs.
 * @returns {Promise<void>}
 */
const updateGristTableWithGeocoding = async (
  sourceData,
  geocodedRows,
  apiKey,
  columnIds
) => {
  if (
    !sourceData.docId ||
    !sourceData.tableId ||
    !sourceData.records ||
    !sourceData.records.length
  ) {
    throw new Error(mviewer.tr("grist.location.target_missing"));
  }

  const gristConfig = getGristConfig();

  const records = sourceData.records
    .map((record, index) => {
      const geocodedRow = geocodedRows[index] || {};

      if (isUngeocodedRow(geocodedRow, gristConfig)) {
        return null;
      }

      return {
        id: record.id,
        fields: {
          [columnIds.longitude]: getGeocodedValue(geocodedRow, "longitude"),
          [columnIds.latitude]: getGeocodedValue(geocodedRow, "latitude"),
        },
      };
    })
    .filter((record) => record && record.id);

  if (!records.length) {
    return;
  }

  await patchRecordsToTable(
    gristConfig.apiUrl,
    sourceData.docId,
    sourceData.tableId,
    { records },
    apiKey
  ).then(readGristJson);
};

/**
 * Ask before replacing existing coordinates in the active localization workflow.
 * @param {string[]} columns Existing coordinate column IDs.
 * @param {string} resultContainerId Workflow result container identifier.
 * @returns {Promise<boolean|null>} True to overwrite, false for new columns, null without a container.
 */
const confirmGristGeocodingOverwrite = (columns, resultContainerId) => {
  const container = document.getElementById(
    resultContainerId || GRIST_RESULT_CONTAINER_ID
  );
  if (!container) return Promise.resolve(null);
  return new Promise((resolve) => {
    const confirmation = new ConfirmAction({
      message: mviewer
        .tr("grist.confirm.coordinates_overwrite")
        .replace("{columns}", () => columns.join(", ")),
      onYes: () => {
        renderGristResultSpinner(resultContainerId);
        resolve(true);
      },
      onNo: () => {
        renderGristResultSpinner(resultContainerId);
        resolve(false);
      },
    });
    container.replaceChildren(confirmation.render());
  });
};

/**
 * Display the geocoding loading spinner in the Grist result step.
 *
 * @returns {void}
 */
const renderGristResultSpinner = (resultContainerId) => {
  const resultContainer = document.getElementById(
    resultContainerId || GRIST_RESULT_CONTAINER_ID
  );
  if (!resultContainer) {
    return;
  }

  resultContainer.innerHTML = `
    <div class="grist-geocoding-result grist-geocoding-result-loading">
      <div class="d-flex justify-content-center align-items-center">
        <div id="grist-geocoding-spinner" class="spinner-grow text-primary spinner-grow-sm" role="status" aria-label="${mviewer.tr("grist.geocoding.loading")}"></div>
        <span class="grist-geocoding-loading-label">${mviewer.tr("grist.geocoding.loading")}</span>
      </div>
    </div>
  `;
};

/**
 * Open the current Grist target table in a new browser tab.
 *
 * @param {Object} importGristArea Active Grist import area component.
 * @returns {Promise<void>}
 */
const openCurrentGristTable = async (importGristArea) => {
  if (!importGristArea) {
    return;
  }

  const tableUrl = await importGristArea.getTargetTableUrl();

  if (tableUrl) {
    window.open(tableUrl, "_blank", "noopener,noreferrer");
  }
};

/**
 * Display the final geocoding status in the Grist result step.
 *
 * @param {{type: string, label: string, message: string, localizedRows: number, totalRows: number, ungeocodedRows: Object[]}} status Result status.
 * @param {Object} options Rendering options.
 * @param {Object} options.importGristArea Active Grist import area component.
 * @param {Function} options.getAddressFields Function returning selected address fields.
 * @param {Function} options.setWizardStep Function changing the Grist wizard step.
 * @returns {void}
 */
const renderGristGeocodingResult = (status, options) => {
  const resultContainer = document.getElementById(
    options.resultContainerId || GRIST_RESULT_CONTAINER_ID
  );
  if (!resultContainer) {
    return;
  }

  if (options.updateLayerSelection !== false) {
    updateSelectLayersButtonForLocalizedRows(
      status.localizedRows,
      GRIST_LOCATION_SWITCH_IDS.address
    );
  }

  const resultActions = [];

  if (status.ungeocodedRows && status.ungeocodedRows.length) {
    const editButton = createGristResultButton(
      mviewer.tr("grist.result.edit"),
      "btn grist-geocoding-result-secondary-button",
      () => openCurrentGristTable(options.importGristArea)
    );
    const retryButton = createGristResultButton(
      mviewer.tr("grist.result.retry"),
      "btn grist-geocoding-result-primary-button",
      () => runGristAddressGeocoding({ ...options, triggerButton: retryButton })
    );

    resultActions.push(editButton, retryButton);
  } else if (status.type === "success") {
    const openButton = createGristResultButton(
      mviewer.tr("grist.result.open"),
      "btn grist-geocoding-result-primary-button",
      () => openCurrentGristTable(options.importGristArea)
    );

    resultActions.push(openButton);
  }

  resultContainer.replaceChildren(
    new GristResult({
      type: status.type,
      label: status.label,
      message: status.message,
      localizedRows: status.localizedRows,
      totalRows: status.totalRows,
      ungeocodedRows: status.ungeocodedRows,
      actions: resultActions,
    }).render()
  );
};

/**
 * Geocode the active source data through BAN using selected address fields.
 *
 * @param {Object} importGristArea Active Grist import area component.
 * @param {Function} getAddressFields Function returning selected address fields.
 * @param {Function} confirmOverwrite Asks whether existing coordinates may be overwritten.
 * @returns {Promise<Object|null>} Result status, or null when confirmation cannot be shown.
 * @throws {Error} When no source data is available or BAN returns an error.
 */
const geocodeAddressFieldsWithBan = async (
  importGristArea,
  getAddressFields,
  confirmOverwrite
) => {
  if (!importGristArea) {
    throw new Error(mviewer.tr("grist.geocoding.source_missing"));
  }

  const sourceData = await importGristArea.getSourceData();
  const selectedFields = getAddressFields();
  let fields = selectedFields;

  if (!fields.length) {
    fields = sourceData.fields;
  }

  if (!sourceData.rows.length || !fields.length) {
    throw new Error(mviewer.tr("grist.geocoding.data_missing"));
  }
  activeGeocodingTotalRows = sourceData.rows.length;

  if (!sourceData.docId || !sourceData.tableId) {
    throw new Error(mviewer.tr("grist.geocoding.upload_required"));
  }

  const columnIds = await ensureGristGeocodingColumns(
    getGristConfig(),
    sourceData,
    importGristArea.apiKey,
    confirmOverwrite
  );
  if (!columnIds) return null;

  const response = await postCsvToBanGeocoding(
    rowsToCsv(sourceData.rows, fields),
    getGristGeocodingConfig()
  );

  if (!response.ok) {
    throw new Error(
      mviewer.tr("grist.geocoding.ban_failed").replace("{status}", () => response.status)
    );
  }

  const geocodedRows = parseCsvRows(await response.text());
  const status = getBanGeocodingStatus(geocodedRows, sourceData.rows);

  await updateGristTableWithGeocoding(
    sourceData,
    geocodedRows,
    importGristArea.apiKey,
    columnIds
  );
  importGristArea.xField = columnIds.longitude;
  importGristArea.yField = columnIds.latitude;
  importGristArea.referential = null;

  return status;
};

/**
 * Run the address geocoding flow from the current Grist source.
 *
 * The source data is loaded again from Grist before calling BAN, then the
 * geocoded longitude/latitude values are written back to the same table.
 *
 * @param {Object} options Geocoding run options.
 * @param {Object} options.importGristArea Active Grist import area component.
 * @param {Function} options.getAddressFields Function returning selected address fields.
 * @param {Function} options.setWizardStep Function changing the Grist wizard step.
 * @param {HTMLButtonElement|null} [options.triggerButton] Button that started the flow.
 * @param {string} [options.resultContainerId] Target result container identifier.
 * @param {boolean} [options.updateLayerSelection=true] Whether to update layer creation state.
 * @returns {Promise<void>}
 */
const runGristAddressGeocoding = async ({
  importGristArea,
  getAddressFields,
  setWizardStep,
  triggerButton = null,
  resultContainerId,
  updateLayerSelection,
} = {}) => {
  const renderOptions = {
    importGristArea,
    getAddressFields,
    setWizardStep,
    resultContainerId,
    updateLayerSelection,
  };

  if (triggerButton) {
    triggerButton.disabled = true;
  }

  setWizardStep(4);
  renderGristResultSpinner(resultContainerId);

  try {
    const status = await geocodeAddressFieldsWithBan(
      importGristArea,
      getAddressFields,
      (columns) => confirmGristGeocodingOverwrite(columns, resultContainerId)
    );
    if (!status) {
      setWizardStep(3);
      return;
    }
    renderGristGeocodingResult(status, renderOptions);
  } catch (error) {
    console.error("Error geocoding with BAN:", error);
    renderGristGeocodingResult(
      {
        type: "failure",
        label: mviewer.tr("grist.result.failure"),
        message: error.message || mviewer.tr("grist.geocoding.no_located_rows"),
        localizedRows: 0,
        totalRows: activeGeocodingTotalRows,
        ungeocodedRows: [],
      },
      renderOptions
    );
  } finally {
    if (triggerButton) {
      triggerButton.disabled = false;
    }
  }
};

export { getBanGeocodingStatus, runGristAddressGeocoding };
