var _conf;
var API = {};

var mviewer = {};

function _isAuthlibMode(user) {
  return user?.auth_mode === "authlib";
}

function _configureLogoutLink() {
  $("#menu_user_logout a").attr("href", _conf.logout_url || "logout");
}

$(document).ready(function () {
  //Get URL Parameters
  if (window.location.search) {
    $.extend(
      API,
      $.parseJSON(
        '{"' +
          decodeURIComponent(
            window.location.search.substring(1).replace(/&/g, '","').replace(/=/g, '":"')
          ) +
          '"}'
      )
    );
  }
  fetch("config.json", {
    method: "GET",
    header: {
      contentType: "application/json",
    },
  })
    .then((r) => r.json())
    .then((data) => {
      //Mviewer Studio version
      // console.groupCollapsed("init app from config");
      _conf = data.app_conf;
      const VERSION = _conf.mviewerstudio_version;
      document.querySelector("#creditInfo").innerHTML =
        `MviewerStudio | Licence GPL-3.0 | Version ${VERSION}`;
      let mvCompliantInfo = document.querySelector("#mviewerCompliantInfo");
      mvCompliantInfo.innerHTML = `${mvCompliantInfo.innerHTML} ${_conf.mviewer_version}`;

      // Update web page title and title in the brand navbar
      document.title = _conf.studio_title;
      $("#studio-title").text(_conf.studio_title);

      // Base layers
      mv.showBaseLayers(_conf.baselayers, "default-bl");
      // Sélection par défaut des 2 1er baselayers
      $("#frm-bl .bl input").slice(0, 2).prop("checked", true).trigger("change");
      $("#frm-bl-visible").val($("#frm-bl-visible option:not(:disabled)").first().val());

      // Map extent
      map2.getView().setCenter(_conf.map.center);
      map2.getView().setZoom(_conf.map.zoom);

      // Form placeholders
      $("#opt-title").attr("placeholder", _conf.app_form_placeholders.app_title);
      $("#opt-logo").attr("placeholder", _conf.app_form_placeholders.logo_url);
      $("#opt-help").attr("placeholder", _conf.app_form_placeholders.help_file);

      // translate
      _initTranslate();

      var csw_providers = [];
      var wms_providers = [];
      if (
        _conf.external_themes &&
        _conf.external_themes.used &&
        _conf.external_themes.url
      ) {
        $.ajax({
          type: "GET",
          url: _conf.external_themes.url,
          success: function (csv) {
            _conf.external_themes.data = Papa.parse(csv, {
              header: true,
            }).data;
            mv.getThemeTable(_conf.external_themes.data);
          },
        });
      } else {
        $("#btn-importTheme").remove();
      }

      nb_providers = 0;

      if (_conf.data_providers && _conf.data_providers.csw) {
        _conf.data_providers.csw.forEach(function (provider, id) {
          var cls = "active";
          if (nb_providers > 0) {
            cls = "";
          }
          csw_provider_html = '<li class="' + cls + '">';
          csw_provider_html +=
            '<a onclick="setActiveProvider(this);" href="#" class="dropdown-item"';
          csw_provider_html +=
            ' data-providertype="csw" data-provider="' + provider.url + '"';
          if (provider.baseref) {
            csw_provider_html += ' data-metadata-app="' + provider.baseref + '"';
          }
          csw_provider_html += ">" + provider.title + "</a></li>";
          csw_providers.push(csw_provider_html);
          nb_providers++;
        });
        $("#providers_list").append(csw_providers.join(" "));
        if (_conf.data_providers.csw.length > 0) {
          $("#providers_list").append('<li role="separator" class="divider"></li>');
        }
      }

      if (_conf.data_providers && _conf.data_providers.wms) {
        _conf.data_providers.wms.forEach(function (provider, id) {
          var cls = "active";
          if (nb_providers > 0) {
            cls = "";
          }
          wms_providers.push(
            '<li class="' +
              cls +
              '">' +
              '<a onclick="setActiveProvider(this);" data-providertype="wms" class="dropdown-item"' +
              ' data-provider="' +
              provider.url +
              '" href="#">' +
              provider.title +
              "</a></li>"
          );
          nb_providers++;
        });

        $("#providers_list").append(wms_providers.join(" "));
        if (_conf.data_providers.wms.length > 0) {
          $("#providers_list").append('<li role="separator" class="divider"></li>');
        }
      }

      Promise.resolve(getUser()).finally(() => {
        if (API.xml) {
          loadApplicationParametersFromRemoteFile(API.xml);
        } else if (API.wmc) {
          loadApplicationParametersFromWMC(API.wmc);
        } else {
          newConfiguration();
        }
      });

      updateProviderSearchButtonState();

      // Default params for layers
      if (_conf.default_params && _conf.default_params.layer) {
        mv.setDefaultLayerProperties(_conf.default_params.layer);
      }
    })
    .catch((err) => {
      console.log(err);
      alertCustom(mviewer.tr("msg.config_load_error"), "danger");
    });
});

//EPSG:2154
proj4.defs(
  "EPSG:2154",
  "+proj=lcc +lat_1=49 +lat_2=44 +lat_0=46.5 +lon_0=3 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs"
);

ol.proj.proj4.register(proj4);

//Map
var map = new ol.Map({
  layers: [
    new ol.layer.Tile({
      source: new ol.source.OSM(),
    }),
  ],
  target: "map",
});

var savedParameters;

//Map_filter
var draw;
var source = new ol.source.Vector({ wrapX: false });
var vector = new ol.layer.Vector({
  source: source,
});
var map2 = new ol.Map({
  layers: [
    new ol.layer.Tile({
      source: new ol.source.OSM(),
    }),
    vector,
  ],
  target: "map_filter",
});
var config;

const getUser = () => {
  if (!_conf.user_info) return;
  return fetch(_conf.user_info, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "X-Auth-Return-To": window.location.href,
    },
  })
    .then(async (r) => {
      if (r.ok) {
        return r.json();
      }
      if (r.status === 401) {
        const payload = await r.json().catch(() => null);
        if (payload && payload.login_url) {
          window.location.assign(payload.login_url);
          return null;
        }
        if (payload && payload.redirect_url) {
          window.location.assign(payload.redirect_url);
          return null;
        }
      }
      return Promise.reject(r);
    })
    .then((data) => {
      if (!data) {
        return;
      }
      var userGroupFullName = "";
      var userGroupSlugName = "";
      var selectGroupPopup = false;
      if (data) {
        mv.updateUserInfo({
          userName: data.user_name,
          name: `${data.first_name} ${data.last_name}`,
        });
        if (data.organisation && data.organisation.legal_name) {
          userGroupFullName = data.organisation.legal_name;
        } else if (data && data.user_groups) {
          if (data.user_groups.length > 1) {
            selectGroupPopup = true;
          } else {
            userGroupFullName = data.user_groups[0].full_name;
            userGroupSlugName = data.user_groups[0].slug_name;
          }
        }
        if (selectGroupPopup) {
          mv.updateUserGroupList(data);
          $("#mod-groupselection").modal({
            backdrop: "static",
            keyboard: false,
          });
        } else {
          mv.updateUserInfo({
            groupSlugName: userGroupSlugName || data.normalize_name,
            groupFullName: userGroupFullName,
          });
        }
        if (_conf.user_info_visible && data.user_name != "anonymous") {
          let connectText = `Connecté en tant que ${data.first_name} ${data.last_name} (${userGroupFullName})`;
          $("#user_connected").text(connectText);
          document.querySelector("#user_connected").classList.remove("d-none");
          if (_isAuthlibMode(data)) {
            _configureLogoutLink();
            document.querySelector("#menu_user_logout").classList.remove("d-none");
          }
        }
      }
    })
    .catch((err) => alertCustom(mviewer.tr("msg.user_info_retrieval_error"), "danger"));
};

var newConfiguration = function (infos) {
  [
    "opt-title",
    "opt-logo",
    "optProxyUrl",
    "opt-favicon",
    "opt-help",
    "opt-home",
    "theme-edit-icon",
    "theme-edit-title",
  ].forEach(function (param, id) {
    $("#" + param).val("");
  });

  $("#optProxyUrl").val(_conf?.proxy);

  // default checked state
  [
    "opt-exportpng",
    "opt-zoomtools",
    "opt-geoloc",
    "opt-mouseposition",
    "opt-studio",
    "opt-measuretools",
    "opt-initialextenttool",
    "opt-mini",
    "opt-showhelp",
    "opt-coordinates",
    "opt-togglealllayersfromtheme",
    "opt-mapprint",
    "opt-addlayerstools",
    "SwitchCustomBackground",
    "SwitchAdvanced",
    "search-closeafterclick",
    "search-querymaponclick",
  ].forEach((id) => {
    document.querySelector(`#${id}`).checked = false;
  });
  ["opt-zoomtools", "opt-measuretools", "opt-initialextenttool"].forEach((id) => {
    document.querySelector(`#${id}`).checked = true;
  });

  $("#opt-style").val("css/themes/default.css").trigger("change");
  $("#frm-searchlocalities").val("ban").trigger("change");
  $("#FadvElasticBlock form").trigger("reset");

  // Icon help
  var icon = "fas fa-home";
  $("#opt-iconhelp").val(icon);
  $("#opt-iconhelp").siblings(".selected-icon").attr("class", "selected-icon");
  $("#opt-iconhelp").siblings(".selected-icon").addClass(icon);

  map.getView().setCenter(_conf.map.center);
  map.getView().setZoom(_conf.map.zoom);
  const newDate = moment();
  config = {
    application: { title: "", logo: "" },
    themes: {},
    date: infos?.date || newDate.toISOString(),
    temp: { layers: {} },
    id: infos?.id || mv.uuid(),
    description: infos?.description || newDate.format("DD-MM-YYYY-HH-mm-ss"),
    isFile: !!infos?.id,
    relation: infos?.relation,
  };
  //Store des parametres non gérés
  savedParameters = { application: [], baselayers: {} };
  $("#themes-list, #liste_applications, #distinct_values")
    .find(".list-group-item")
    .remove();
  $("#frm-bl .custom-bl").remove();
  $("#nameAppBlock").empty();

  // Gestion des accordéons
  ["collapseHomePage", "collapseFondPlan", "collapseElasticSearch"].forEach(
    function (param) {
      $("#" + param).collapse("hide");
    }
  );

  // Gestion des fonds de plan
  $("#frm-bl .bl input").prop("checked", false).trigger("change");
  $("#frm-bl .bl input").slice(0, 2).prop("checked", true).trigger("change");
  $("#frm-bl-mode").val("default").trigger("change");
  $("#frm-bl-visible").val($("#frm-bl-visible option:not(:disabled)").first().val());

  //Init advanced options
  $(".advanced").css("display", "none");

  // Init du wizard
  $("#stepStudio").find(".nav-item a:first").tab("show");
  $("#navWizFadv").css("display", "none");
};

var loadLayers = function (themeid) {
  var theme = config.themes[themeid];
  if (theme) {
    $.each(theme.layers, function (index, layer) {
      addLayer(layer.title, layer.id, layer.index);
    });
  }
};

var deleteThemeItem = function (btn) {
  var el = $(btn).closest(".list-group-item")[0];
  var themeid = $(el).attr("data-themeid");
  deleteTheme(themeid);
  el && el.parentNode.removeChild(el);
};

var deleteLayerItem = function (btn, themeid) {
  var el = $(btn).closest(".layers-list-item")[0];
  deleteLayer(el.getAttribute("data-layerid"), themeid, el.getAttribute("data-groupid"));
  el && el.parentNode.removeChild(el);
};

var deleteGroupItem = function (btn, themeid) {
  var el = $(btn).closest(".list-group-item")[0];
  deleteGroup(el.id, themeid);
  el && el.parentNode.removeChild(el);
};

setConf = (key, value) => {
  _conf[key] = value;
};

getConf = (key) => _conf[key];

sortLayers = function (fromIndex, toIndex) {
  var themeid = mv.getCurrentThemeId();
  var arr = config.themes[themeid].layers;
  var element = arr[fromIndex];
  arr.splice(fromIndex, 1);
  arr.splice(toIndex, 0, element);
};

$("input[type=file]").change(function () {
  loadApplicationParametersFromFile();
});

var addLayer = function (title, layerid, themeid, groupid) {
  // test if theme is saved
  if (!config.themes[themeid]) {
    saveThemes();
  }
  var item = $(groupid ? `#${groupid} .list-group` : `#themeLayers-${themeid}`).append(`
        <div id="${layerid}" class="layer_item list-group-item layers-list-item nested-3" data-layerid="${layerid}" data-themeid="${themeid}" data-groupid="${groupid}">
            <span class="layer-name moveList">${title}</span>
            <div class="layer-options-btn" style="display:inline-flex; justify-content: end;">
                <button class="btn btn-sm btn-secondary" onclick={mv.setCurrentThemeId("${themeid}");}><span class="layer-move moveList" i18n="move" title="Déplacer"><i class="bi bi-arrows-move"></i></span></button>
                <button class="btn btn-sm btn-secondary deleteLayerButton" onclick="deleteLayerItem(this, '${themeid}');"><span class="layer-remove" i18n="delete" title="Supprimer"><i class="bi bi-x-circle"></i></span></button>
                <button class="btn btn-sm btn-info" onclick="mv.setCurrentGroupId(this), editLayer(this, '${themeid}', '${layerid}');"><span class="layer-edit" i18n="edit_layer" title="Editer cette couche"><i class="bi bi-gear-fill"></i></span></button>
            </div>
        </div>`);
  return item;
};

var addGroup = (themeid, title, groupId) => {
  // test if theme is saved
  if (!config.themes[themeid]) {
    saveThemes();
  }
  const item = $(`#themeGroups-${themeid}`).append(`
    <div id="${groupId}" class="group-item list-group-item nested-2" data-themeid="${themeid}">
      <div class="layers-list-item">
        <input type="text" class="group-name form-control col-4 d-inline" value="${title}" aria-label="title">
        <div class="layer-options-btn" style="display:inline-flex; justify-content: end;">
            <button class="btn btn-sm btn-secondary" onclick={mv.setCurrentThemeId("${themeid}");}><span class="layer-move moveList" i18n="move" title="Déplacer"><i class="bi bi-arrows-move"></i></span></button>
            <button class="btn btn-sm btn-secondary deleteLayerButton" onclick="deleteGroupItem(this, '${themeid}'), displayGroupsPanel('${themeid}');"><span class="group-remove" i18n="delete" title="Supprimer"><i class="bi bi-x-circle"></i></span></button>
        </div>
      </div>
      <div class="layer_item list-group list-group-item nested-sortable-layers mt-3 mb-2 min-h-1"></div>
    </div>`);
  initializeNestedSortables();
  return item;
};

var editLayer = function (item, themeid, layerid) {
  mv.setCurrentThemeId(themeid);
  mv.setCurrentLayerId(layerid);

  var element = $(item).parent().parent();
  element.addClass("active");
  if (!layerid) {
    layerid = element.attr("data-layerid");
  }
  var groupid = mv.getCurrentGroupId();

  if (layerid != "undefined") {
    $("#mod-layerOptions").modal("show");
    mv.showLayerOptions(element, themeid, layerid, groupid);
  } else {
    $("#input-ogc-filter").val("");
    $("#csw-results .csw-result").remove();
    $("#mod-layerNew").modal("show");
  }
};

var importThemes = function () {
  $("#tableThemaExt .selected").each(function (id, item) {
    var url = $(item).attr("data-url");
    var id = $(item).attr("data-theme-id");
    var label = $(item).attr("data-theme-label");
    addTheme(label, true, id, false, url, "default");
  });
  $("#mod-themesview").modal("hide");
};

sortThemes = function () {
  var orderedThemes = {};
  $(".themes-list-item").each(function (i, item) {
    var id = $(this).attr("data-themeid");
    orderedThemes[id] = config.themes[id];
  });
  config.themes = orderedThemes;
};

//D'n'D themes
var sortableThemeList = Sortable.create(document.getElementById("themes-list"), {
  handle: ".moveList",
  animation: 150,
  ghostClass: "ghost",
  onEnd: function (evt) {
    sortThemes();
  },
});

var sortableElement = function (targetId, callback) {
  Sortable.create(document.getElementById(targetId), {
    handle: ".moveList",
    animation: 150,
    ghostClass: "ghost",
    fallbackOnBody: true,
    swapThreshold: 0.65,
    onEnd: function (evt) {
      callback(evt);
    },
  });
};
sortableElement("themes-list", sortThemes);

//D'n'D groups && layers
function initializeNestedSortables() {
  const nestedSortablesGroups = document.querySelectorAll(".nested-sortable-groups");
  const nestedSortablesLayers = document.querySelectorAll(".nested-sortable-layers");

  // For groups
  nestedSortablesGroups.forEach((sortableElement) => {
    if (!sortableElement.getAttribute("data-sortable-initialized")) {
      let groupSortable = new Sortable(sortableElement, {
        handle: ".moveList",
        animation: 150,
        ghostClass: "ghost",
        forceFallback: true,
        fallbackOnBody: true,
        swapThreshold: 0.65,
        group: {
          name: "groups",
          pull: true,
          put: ["groups"],
        },
        onEnd: function (evt) {
          const item = evt.item;
          const fromThemeId = evt.from.closest(".themes-list-item")?.id;
          const toThemeId = evt.to.closest(".themes-list-item")?.id;
          const toGroupId = evt.to.closest(".group-item")?.id
            ? evt.to.closest(".group-item").id
            : null;

          item.setAttribute("data-groupid", toGroupId);
          item.setAttribute("data-themeid", toThemeId);

          config.themes[toThemeId].groups.forEach((group) => {
            if (group.id === item.getAttribute("data-groupid")) {
              group["data-themeid"] = toThemeId;
            }
          });
          // search old index position
          const index = config.themes[fromThemeId].groups.findIndex(
            (group) => group.id === item.id
          );
          // if index exists from config, change position
          if (index !== -1) {
            // remove config position
            let itemToMove = config.themes[fromThemeId].groups.splice(
              evt.oldDraggableIndex,
              1
            )[0];
            // insert to correct position
            config.themes[fromThemeId].groups.splice(evt.newIndex, 0, itemToMove);
          }
        },
      });
      mv.sortableInstances.push(groupSortable);
      sortableElement.setAttribute("data-sortable-initialized", true);
    }
  });

  // For layers
  nestedSortablesLayers.forEach((sortableElement) => {
    if (!sortableElement.getAttribute("data-sortable-initialized")) {
      let layerSortable = new Sortable(sortableElement, {
        handle: ".moveList",
        ghostClass: "ghost",
        forceFallback: true,
        fallbackOnBody: true,
        swapThreshold: 0.65,
        group: {
          name: "layers",
          pull: true,
          put: ["layers"],
        },
        onEnd: function (evt) {
          const item = evt.item;
          const fromThemeId = evt.from.closest(".themes-list-item")?.id;
          const fromGroupId = evt.from.closest(".group-item")?.id
            ? evt.from.closest(".group-item").id
            : null;
          const toThemeId = evt.to.closest(".themes-list-item")?.id;
          const toGroupId = evt.to.closest(".group-item")?.id
            ? evt.to.closest(".group-item").id
            : "undefined";
          const newIndex = evt.newIndex;
          item.setAttribute("data-groupid", toGroupId);
          item.setAttribute("data-themeid", toThemeId);

          // Cherche l'index de départ en fonction de si le layer bougé vient d'un groupe ou un thème
          const index = fromGroupId
            ? config.themes[fromThemeId].groups
                .find((group) => group.id === fromGroupId)
                .layers.findIndex((layer) => layer.id === item.id)
            : config.themes[fromThemeId].layers.findIndex(
                (layer) => layer.id === item.id
              );
          // Si l'index éxiste, suppr l'item de la position de départ et l'ajoute à l'arrivée
          if (index !== -1) {
            // Si le thème n'a pas de layer, on set theme.layers à []
            if (!config.themes[fromThemeId].layers)
              config.themes[fromThemeId].layers = [];
            // Si le groupe d'arrivé n'a pas de layers, on set group.layers à []
            if (toGroupId !== "undefined")
              if (
                !config.themes[toThemeId].groups.find((group) => group.id === toGroupId)
                  .layers
              )
                config.themes[toThemeId].groups.find(
                  (group) => group.id === toGroupId
                ).layers = [];
            // On récupère l'élément à bouger
            const [itemToMove] = fromGroupId
              ? config.themes[fromThemeId].groups
                  .find((group) => group.id === fromGroupId)
                  .layers.splice(index, 1)
              : config.themes[fromThemeId].layers.splice(index, 1);
            // On ajoute l'élément dans le groupe d'arrivé
            toGroupId !== "undefined"
              ? config.themes[toThemeId].groups
                  .find((group) => group.id === toGroupId)
                  .layers.splice(newIndex, 0, itemToMove)
              : config.themes[toThemeId].layers.splice(newIndex, 0, itemToMove);
          }

          config.themes[toThemeId].layers.forEach((layer) => {
            if (layer.id === item.getAttribute("data-layerid")) {
              layer["data-groupid"] = toGroupId;
              layer["data-themeid"] = toThemeId;
            }
          });
        },
      });
      mv.sortableInstances.push(layerSortable);

      // Marquer cet élément comme "initialisé" pour éviter les doublons
      sortableElement.setAttribute("data-sortable-initialized", true);
    }
  });
}

// init on DOM loading
initializeNestedSortables();

var addTheme = function (title, collapsed, themeid, icon, url, layersvisibility) {
  if (url) {
    //external theme
    $("#themes-list").append(`
            <div class="theme_item list-group-item bg-light themes-list-item my-2" data-theme-url="${url}" data-theme="${title}" data-themeid="${themeid}" data-theme-collapsed="${collapsed}" data-theme-icon="${icon}" data-theme-layersvisibility="${layersvisibility}">
                <div class="theme-infos">
                    <span class="theme-name moveList">${title}</span><span class="theme-infos-layer">Ext.</span>
                </div>
                <div class="theme-options-btn">
                    <button class="btn btn-sm btn-secondary" ><span class="theme-move moveList" id18="move" title="Déplacer"><i class="bi bi-arrows-move"></i></span></button>
                    <button class="btn btn-sm btn-secondary" onclick="deleteThemeItem(this);" ><span class="theme-remove" id18="delete" title="Supprimer"><i class="bi bi-x-circle"></i></span></button>
                    <button class="btn btn-sm btn-info" onclick="editThemeExt(this);"><span class="theme-edit" id18="edit_layer" title="Editer ce thème"><i class="bi bi-gear-fill"></i></span></button>
                </div>
            </div>`);
  } else {
    $("#themes-list").append(
      `<div class="theme_item list-group-item bg-light themes-list-item nested-1 my-2" id="${themeid}" data-theme="${title}" data-themeid="${themeid}" data-theme-collapsed="${collapsed}" data-theme-icon="${icon}">
          <div class="theme-infos ">
              <span type="button" class="selected-icon ${icon} picker-button" data-bs-target="#iconPicker" data-bs-toggle="modal"></span>
              <input type="text" class="theme-name form-control col-6 d-inline" value="${title}" aria-label="title">
              <span class="theme-infos-layer">0</span>
              <div class="custom-control custom-switch m-2">
                <input type="checkbox" class="custom-control-input" id="${themeid}-theme-edit-collapsed" ${collapsed === "false" ? "checked" : ""}>
                <label class="custom-control-label" for="${themeid}-theme-edit-collapsed"><span i18n="modal.theme.paramspanel.opt_unfolded">Déroulée par défaut</span></label>
              </div>
          </div>
          <div class="theme-options-btn text-right">
              <button onclick="mv.setCurrentThemeId('${themeid}'), mv.getConfGroups(), displayGroupsPanel('${themeid}');" class="btn btn-sm btn-outline-info" id="btn-addGroup-${themeid}" data-themeid="${themeid}" ><i class="bi bi-plus-lg"></i>Ajouter un groupe</button>
              <button onclick={mv.setCurrentThemeId("${themeid}");} class="btn btn-sm btn-outline-info" id="btn-addLayer-${themeid}" data-bs-target="#mod-layerNew" data-themeid="${themeid}" data-bs-toggle="modal"><i class="bi bi-plus-lg"></i> Ajouter une donnée</button>
              <button class="btn btn-sm btn-secondary"><span class="theme-move moveList" title="Déplacer"><i class="bi bi-arrows-move"></i></span></button>
              <button class="btn btn-sm btn-secondary" onclick="deleteThemeItem(this);" ><span class="theme-remove" title="Supprimer"><i class="bi bi-x-circle"></i></span></button>               
          </div>
          <div>
            <div id="themeGroups-${themeid}" class="group_list theme-group-list list-group mt-3 mb-2 p-2 nested-sortable-groups ${mv.getNewTheme() ? "hideBlock" : ""}"> Groupes </div>
            <div id="themeLayers-${themeid}" class="layer_item theme-layer-list list-group mt-3 mb-2 p-2 nested-sortable-layers"> Données </div>
          </div>
      </div>`
    );
    initializeNestedSortables();
  }
  config.themes[themeid] = {
    title: title,
    id: themeid,
    icon: icon,
    collapsed: collapsed,
    layersvisibility: layersvisibility,
    url: url,
    layers: [],
  };
};

// Display groups div if at least one group in
const displayGroupsPanel = (themeId) => {
  if ($(`#${themeId} .group_list`).children().length !== 0) {
    $(`#${themeId} .group_list`).removeClass("hideBlock").addClass("showBlock");
  } else {
    $(`#${themeId} .group_list`).removeClass("showBlock").addClass("hideBlock");
  }
};

// Only one checkbox "collapsed" checked
$("#themes-list").on("change", ".custom-control-input", function () {
  if ($(this).is(":checked")) {
    $("#themes-list .custom-control-input").not(this).prop("checked", false);
  }
});

const getGristWizardContentSteps = () =>
  Array.from(document.querySelectorAll("#newLayerByGrist > div:not(#grist-footer)"));

const setGristWizardStep = (step) => {
  const steps = getGristWizardContentSteps();
  const importGristAreaContainer = document.getElementById("newLayerByGrist");
  const gristWizardContainer = document.getElementById("newlayer-grist-wizard");
  const backButton = document.getElementById("gristWizardBackButton");
  const nextButton = document.getElementById("gristWizardNextButton");
  const maxStep = steps.length || 1;
  const activeStep = Math.min(Math.max(Number(step) || 1, 1), maxStep);

  gristWizardContainer?._gristWizard?.changeStep(activeStep);
  steps.forEach((contentStep, index) => {
    contentStep.classList.toggle("d-none", index + 1 !== activeStep);
  });

  [backButton, nextButton].forEach((button) => {
    if (button) {
      button.dataset.step = activeStep;
    }
  });

  backButton?.classList.toggle(
    "d-none",
    activeStep <= 1 || !importGristAreaContainer
  );
  nextButton?.classList.toggle(
    "d-none",
    activeStep >= maxStep || !importGristAreaContainer
  );
  if (nextButton) {
    nextButton.disabled =
      (activeStep === 1 && nextButton.dataset.apiKeyReady !== "true") ||
      (activeStep === 2 && nextButton.dataset.ready !== "true");
  }
};

document
  .getElementById("mod-layerNew")
  .addEventListener("show.bs.modal", function (event) {
    // `event.relatedTarget` est l'élément déclencheur (le bouton)
    const button = event.relatedTarget;
    const themeId = button.getAttribute("data-themeid");
    const selectLayersButton = document.getElementById("selectLayersButton");
    selectLayersButton.setAttribute("data-themeid", themeId);
    // init Grist wizard
    const gristWizardContainer = document.getElementById("newlayer-grist-wizard");
    const GristWizard = mv.components && mv.components.grist && mv.components.grist.gristWizard;
    if (gristWizardContainer && GristWizard) {
      gristWizardContainer.replaceChildren();
      const gristWizard = new GristWizard({
        step: 1,
      });
      gristWizard.appendTo(gristWizardContainer);
      gristWizardContainer._gristWizard = gristWizard;
    }
    // init import grist area - target id newLayerByGrist
    const importGristAreaContainer = document.getElementById("newLayerByGrist");
    const gristAuthContainer = document.getElementById("grist-auth");
    const gristDataContainer = document.getElementById("grist-data");
    const ImportGristArea = mv.components && mv.components.grist && mv.components.grist.importGristArea;
    const hideImportGristArea = () => {
      if (!importGristAreaContainer || !gristDataContainer) {
        return;
      }
      gristDataContainer.replaceChildren();
      const nextButton = document.getElementById("gristWizardNextButton");
      if (nextButton) {
        nextButton.dataset.apiKeyReady = "false";
      }
      mv.utils?.grist?.validation?.disableGristWizardNextButton();
      setGristWizardStep(1);
    };
    const showImportGristArea = (apiKey) => {
      if (!importGristAreaContainer || !gristDataContainer || !ImportGristArea) {
        return;
      }
      gristDataContainer.replaceChildren();
      const importGristArea = new ImportGristArea({
        apiKey,
      });
      gristDataContainer.appendChild(importGristArea.render());
      mv.utils?.grist?.validation?.disableGristWizardNextButton();
      const nextButton = document.getElementById("gristWizardNextButton");
      if (nextButton) {
        nextButton.dataset.apiKeyReady = "true";
      }
      setGristWizardStep(1);
    };

    hideImportGristArea();

    // init api key UI - target id grist-auth
    const GristApiKey = mv.components && mv.components.grist && mv.components.grist.gristApiKey;
    if (gristAuthContainer && GristApiKey) {
      gristAuthContainer.replaceChildren();
      const gristApiKey = new GristApiKey(
        _conf.grist.api_url || _conf.grist.instance_url,
        "https://grist.numerique.gouv.fr/account/developer",
        {
          onValidApiKey: showImportGristArea,
          onInvalidApiKey: hideImportGristArea,
        }
      );
      gristAuthContainer.appendChild(gristApiKey.render());
    }
  });

$("#mod-layerNew").on("click", '[data-bs-toggle="pill"]', function () {
  if (this.getAttribute("data-bs-target") !== "#newlayer-grist") {
    document.getElementById("gristWizardBackButton")?.classList.add("d-none");
    document.getElementById("gristWizardNextButton")?.classList.add("d-none");
    return;
  }

  const currentStep =
    Number(document.getElementById("gristWizardNextButton")?.dataset.step) || 1;
  setGristWizardStep(currentStep);
});

$("#mod-layerNew").on("click", "#gristWizardBackButton", function () {
  setGristWizardStep((Number(this.dataset.step) || 1) - 1);
});

$("#mod-layerNew").on("click", "#gristWizardNextButton", function () {
  setGristWizardStep((Number(this.dataset.step) || 1) + 1);
});

// Update layers counter
$("#mod-layerNew").on("click", "#selectLayersButton", function () {
  const themeId = mv.getCurrentThemeId();
  const th = $(`div[data-themeid="${themeId}"]`);
  var nb_layers = $(`#${themeId} .theme-layer-list`).children(".list-group-item").length;
  th.find(".theme-infos-layer").text(nb_layers);
  setGristWizardStep(getGristWizardContentSteps().length);
});

// New save function to override old one to edit and save all the themes at the same time now.
var saveThemes = function () {
  const themes = $(".themes-list-item");
  for (i = 0; i < themes.length; i++) {
    const theme = themes[i];
    const themeid = theme.getAttribute("data-themeid");
    const th = $(`div[data-themeid="${themeid}"]`);
    const title = th.attr("data-theme-url")
      ? theme.getAttribute("data-theme")
      : th.find(".theme-name").val();
    const icon = th.attr("data-theme-icon");
    const collapsed = !$(`#${themeid}-theme-edit-collapsed`).prop("checked");

    config.themes[themeid].title = title;
    config.themes[themeid].id = themeid;
    config.themes[themeid].collapsed = collapsed;
    config.themes[themeid].icon = icon;
  }
};

var saveGroups = () => {
  const themes = $(".themes-list-item");
  for (i = 0; i < themes.length; i++) {
    const theme = themes[i];
    const themeId = theme.getAttribute("data-themeid");
    const groups = $(`#${themeId}`).find(".group-item");

    for (j = 0; j < groups.length; j++) {
      const group = groups[j];
      const groupId = group.id;

      const gr = $(`div[id="${groupId}"]`);
      const groupName = gr.find(".group-name").val();

      if (config.themes[themeId].groups) {
        config.themes[themeId].groups.find((group) => group.id === groupId).id = groupId;
        config.themes[themeId].groups.find((group) => group.id === groupId).name =
          groupName;
      }
    }
  }
};

var editThemeExt = function (item) {
  $("#themes-list .list-group-item").removeClass("active");
  $(item).parent().parent().addClass("active");
  var themeid = $(item).parent().parent().attr("data-themeid");
  $("#themeExt-edit").attr("data-themeid", themeid);
  document.getElementById("nameThemeExt").innerHTML = "";
  var title = $(item).parent().parent().attr("data-theme");
  var titleBlock = document.getElementById("nameThemeExt");
  titleBlock.append(title);
  var layersvisibility = $(item).parent().parent().attr("data-theme-layersvisibility");
  $("#themeext-layersvisibility").val(layersvisibility);
  $("#mod-themeExtOptions").modal("show");
};

var saveThemeExt = function () {
  //get active item in left panel
  var theme = $("#themes-list .active");
  //get edited values
  var themeid = $("#themeExt-edit").attr("data-themeid");
  var layersvisibility = $("#themeext-layersvisibility").val();
  theme.attr("data-theme-layersvisibility", layersvisibility);
  //save theme locally
  config.themes[themeid].layersvisibility = layersvisibility;
  //deactivate theme edition
  $("#themes-list .list-group-item").removeClass("active");
  $("#mod-themeExtOptions").modal("hide");
};

var deleteTheme = function (themeid) {
  delete config.themes[themeid];
};

var deleteLayer = function (layerid, themeid, groupid) {
  if (groupid == undefined || !groupid || groupid == "undefined") {
    var index = config.themes[themeid].layers.findIndex(function (l) {
      return l.id === layerid;
    });
    config.themes[themeid].layers.splice(index, 1);
  } else {
    var index = config.themes[themeid].groups
      .find((group) => group.id === groupid)
      .layers.findIndex(function (l) {
        return l.id === layerid;
      });
    config.themes[themeid].groups
      .find((group) => group.id === groupid)
      .layers.splice(index, 1);
  }
};

var deleteGroup = function (groupid, themeid) {
  var index = config.themes[themeid].groups.findIndex(function (g) {
    return g.id === groupid;
  });
  config.themes[themeid].groups.splice(index, 1);
};

var createId = function (obj) {
  var d = new Date();
  var df =
    d.getFullYear() +
    ("0" + (d.getMonth() + 1)).slice(-2) +
    ("0" + d.getDate()).slice(-2) +
    ("0" + d.getHours()).slice(-2) +
    ("0" + d.getMinutes()).slice(-2) +
    ("0" + d.getSeconds()).slice(-2);
  return obj + "-" + df;
};

var createBaseLayerDef = function (bsl) {
  var parameters = "";
  $.each(bsl, function (param, value) {
    if (param === "attribution") {
      value = mv.escapeXml(value);
    }
    parameters += param + '="' + value + '" ';
  });
  return parameters;
};

var deleteApplication = (id) => {
  return fetch(`${_conf.api}/${id}`, {
    method: "DELETE",
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
    .then((r) => r.success && showHome())
    .then(alertCustom("Application supprimée avec succès !", "info"))
    .catch((err) => alertCustom("Suppression impossible.", "danger"));
};

var showAlertDelApp = (id) => {
  genericModalContent.innerHTML = "";
  genericModalContent.innerHTML = `
                <div class="modal-header">
                    <h5 class="modal-title" i18n="modal.exit.title">Attention</h5>
                    <button type="button" class="close" data-bs-dismiss="modal" aria-label="Close"><span aria-hidden="true">&times;</span></button>
                </div>
                <div class="modal-body">
                    <p i18n="confirm.delete_app">
                      Êtes-vous sûr de vouloir supprimer votre application définitivement ?
                    </p>
                    <a class="cardsClose save-close zoomCard" data-bs-dismiss="modal" onclick="deleteApplication('${id}');">
                        <i class="ri-delete-bin-2-line"></i>
                        <span i18n="btn.delete_go_home">Supprimer mon application et retourner à l'accueil</span>
                    </a>
                    <a class="cardsClose notsave-close zoomCard" class="close" data-bs-dismiss="modal" aria-label="Close">
                        <i class="ri-arrow-go-back-line"></i>
                        <span i18n="cancel">Annuler</span>
                    </a>
                    <a class="returnConf-close" class="close" data-bs-dismiss="modal" aria-label="Close"><i class="ri-arrow-left-line"></i> <span i18n="modal.exit.previous">${mviewer.tr(
                      "delete.request.back"
                    )}</span></a>                    
                </div>
            `;
  $("#genericModal").modal("show");
};

var showAlertDelAppFromList = (id) => {
  genericModalContent.innerHTML = "";
  genericModalContent.innerHTML = `
        <div class="modal-header">
            <h5 class="modal-title" i18n="modal.exit.title">${mviewer.tr(
              "delete.request.warning"
            )}</h5>
            <button type="button" class="close" data-bs-toggle="modal" data-bs-target="#mod-importfile" aria-label="Close"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
            <p i18n="confirm.delete_app">
              ${mviewer.tr("delete.request.title")}
            </p>
            <a class="cardsClose save-close zoomCard" data-bs-toggle="modal" data-bs-target="#mod-importfile" onclick="deleteAppFromList('${id}');">
                <i class="ri-delete-bin-2-line"></i>
                <span i18n="btn.delete">${mviewer.tr("delete.request.delete")}</span>
            </a>
            <a class="cardsClose notsave-close zoomCard" class="close" data-bs-toggle="modal" data-bs-target="#mod-importfile" aria-label="Close">
                <i class="ri-arrow-go-back-line"></i>
                <span i18n="cancel">${mviewer.tr("delete.request.cancel")}</span>
            </a>
            <a class="returnConf-close" class="close" data-bs-toggle="modal" data-bs-target="#mod-importfile" aria-label="Close"><i class="ri-arrow-left-line"></i> <span i18n="modal.exit.previous">Retour</span></a>                    
        </div>
    `;
  $("#genericModal").modal("show");
};

var deleteAppFromList = (id) => {
  deleteApplication(id).then((r) => {
    document.getElementById("liste_applications").innerHTML = "";
    mv.getListeApplications();
  });
};

var getConfig = () => {
  var padding = function (n) {
    return "\r\n" + " ".repeat(n);
  };
  var savedProxy = "";
  var olscompletion = "";
  var elasticsearch = "";
  // Url du studio
  var studioUrl = "";

  if ($("#opt-studio").prop("checked")) {
    let readURL = new URL(window.location.href);
    studioUrl = `${readURL.origin}${readURL.pathname}?xml=`;
  }

  var application = [
    "<application",
    'title="' + $("#opt-title").val() + '"',
    'logo="' + $("#opt-logo").val() + '"',
    'favicon="' + $("#opt-favicon").val() + '"',
    'help="' + $("#opt-help").val() + '"',
    'titlehelp="' + $("#opt-titlehelp").val() + '"',
    'iconhelp="' + $("#opt-iconhelp").val() + '"',
    'home="' + $("#opt-home").val() + '"',
    'style="' + $("#opt-style").val() + '"',
    'zoomtools="' + ($("#opt-zoomtools").prop("checked") === true) + '"',
    'initialextenttool="' + ($("#opt-initialextenttool").prop("checked") === true) + '"',
    'exportpng="' + ($("#opt-exportpng").prop("checked") === true) + '"',
    'showhelp="' + ($("#opt-showhelp").prop("checked") === true) + '"',
    'coordinates="' + ($("#opt-coordinates").prop("checked") === true) + '"',
    'measuretools="' + ($("#opt-measuretools").prop("checked") === true) + '"',
    'mouseposition="' + ($("#opt-mouseposition").prop("checked") === true) + '"',
    'geoloc="' + ($("#opt-geoloc").prop("checked") === true) + '"',
    'studio="' + studioUrl + '"',
    'togglealllayersfromtheme="' +
      ($("#opt-togglealllayersfromtheme").prop("checked") === true) +
      '"',
    'mapprint="' + ($("#opt-mapprint").prop("checked") === true) + '"',
    'addlayerstools="' + ($("#opt-addlayerstools").prop("checked") === true) + '"',
  ];

  config.title = $("#opt-title").val();

  if (config.title == "") {
    $("#opt-title").addClass("is-invalid");
    alertCustom(mviewer.tr("msg.alert_app_name"), "danger");
  }

  savedParameters.application.forEach(function (parameter, id) {
    $.each(parameter, function (prop, val) {
      application.push(prop + '="' + val + '"');
    });
  });
  application = application.join(padding(4)) + ">" + padding(0) + "</application>";
  savedProxy = `${padding(0)}<proxy url=""/>`;
  if ($("#optProxyUrl").val() && _conf.proxy) {
    savedProxy = `${padding(0)}<proxy url="${$("#optProxyUrl").val() || _conf.proxy}"/>`;
  }
  var search_params = {
    bbox: false,
    localities: false,
    features: false,
    static: false,
    querymaponclick: false,
    closeafterclick: false,
  };
  if ($("#SwitchAdressSearch").is(":checked")) {
    olscompletion = [
      padding(0) + '<olscompletion type="' + $("#frm-searchlocalities").val() + '"',
      'url="' + $("#opt-searchlocalities-url").val() + '"',
      'attribution="' + $("#opt-searchlocalities-attribution").val() + '" />',
    ].join(" ");
    if ($("#search-querymaponclick").prop("checked")) {
      search_params.querymaponclick = "true";
    }
    if ($("#search-closeafterclick").prop("checked")) {
      search_params.closeafterclick = "true";
    }
    search_params.localities = true;
    search_params.inputlabel = $("#opt-searchlocalities-inputlabel").val();
  }
  if (
    $("#frm-globalsearch").val() === "elasticsearch" &&
    $("#opt-elasticsearch-url").val()
  ) {
    elasticsearch = [
      padding(0) + '<elasticsearch url="' + $("#opt-elasticsearch-url").val() + '"',
      'geometryfield="' + $("#opt-elasticsearch-geometryfield").val() + '"',
      'linkid="' + $("#opt-elasticsearch-linkid").val() + '"',
      'doctypes="' + $("#opt-elasticsearch-doctypes").val() + '"',
      'mode="' + ($("#opt-elasticsearch-mode").val() || "match") + '"',
      'version="' + $("#opt-elasticsearch-version").val() + '" />',
    ].join(" ");
    if ($("#opt-elasticsearch-doctypes").val().length >= 0) {
      search_params.static = "true";
    }
    if ($("#opt-elasticsearch-bbox").prop("checked")) {
      search_params.bbox = "true";
    }
  }
  if ($("#opt-searchfeatures").prop("checked")) {
    search_params.features = true;
  }

  searchparameters =
    padding(0) +
    '<searchparameters bbox="' +
    search_params.bbox +
    '" localities="' +
    search_params.localities +
    '" features="' +
    search_params.features +
    '" static="' +
    search_params.static +
    '" inputlabel="' +
    search_params.inputlabel +
    '" querymaponclick="' +
    search_params.querymaponclick +
    '" closeafterclick="' +
    search_params.closeafterclick +
    '"/>';

  var maxextentStr = "";
  if ($("#opt-maxextent").prop("checked")) {
    maxextent = map.getView().calculateExtent();
    maxextentStr = `maxextent="${maxextent}"`;
  }

  var extentStr = "";
  extent = map.getView().calculateExtent();
  extentStr = `extent="${extent}"`;

  var center = map.getView().getCenter().join(",");
  var zoom = map.getView().getZoom();
  var mapoptions =
    padding(0) +
    '<mapoptions projection="EPSG:3857" center="' +
    center +
    '" maxzoom="' +
    $("#opt-maxzoom").val() +
    '" zoom="' +
    zoom +
    '" ' +
    extentStr +
    " " +
    maxextentStr +
    "/>";

  var baseLayersMode = $("#frm-bl-mode").val();
  var visibleBaselayer = $("#frm-bl-visible").val();
  var baseLayers = [padding(0) + '<baselayers style="' + baseLayersMode + '">'];
  $(".bl input:checked").each(function (i, b) {
    // set first bl visible
    const baseLayerId = $(b).parent().parent().attr("data-layerid");

    var baseLayer =
      _conf.baselayers[baseLayerId] ||
      savedParameters.baselayers[baseLayerId] ||
      getConf("customBaseLayers")[baseLayerId];
    var definition = [
      '<baselayer visible="false" ',
      createBaseLayerDef(baseLayer),
      " ></baselayer>",
    ].join("");
    if (baseLayer.id === visibleBaselayer) {
      definition = definition.replace('visible="false"', 'visible="true"');
    }
    baseLayers.push(padding(4) + definition);
  });
  baseLayers.push(padding(0) + "</baselayers>");
  var themes = [
    padding(0) + '<themes mini="' + ($("#opt-mini").prop("checked") === true) + '">',
  ];
  // Respect theme order
  $(".themes-list-item").each(function (id, theme) {
    saveThemes();
    saveGroups();
    var themeid = $(theme).attr("data-themeid");
    if (config.themes[themeid]) {
      var t = config.themes[themeid];
      var theme = [];
      if (t.url) {
        theme = [
          padding(4) +
            '<theme id="' +
            t.id +
            '" url="' +
            t.url +
            '" name="' +
            t.title +
            '" collapsed="' +
            t.collapsed +
            '" icon="' +
            t.icon +
            '" layersvisibility="' +
            t.layersvisibility +
            '">',
        ];
      } else {
        theme = [
          padding(4) +
            '<theme id="' +
            t.id +
            '" name="' +
            t.title +
            '" collapsed="' +
            t.collapsed +
            '" icon="' +
            t.icon +
            '">',
        ];
      }
      // push groupes
      $(t.groups).each((i, g) => {
        var group = mv.writeGroupNode(g);
        theme.push(group);
      });
      // push layers hors groupes
      $(t.layers).each(function (i, l) {
        var layer = mv.writeLayerNode(l);
        theme.push(layer);
      });

      themes.push(theme.join(" "));
      themes.push(padding(4) + "</theme>");
    }
  });
  themes.push(padding(0) + "</themes>");

  const mviewerVersion = _conf?.mviewer_version || "";

  var conf = [
    '<?xml version="1.0" encoding="UTF-8"?>\r\n<config mviewerversion="' +
      mviewerVersion +
      '" mviewerstudioversion="' +
      _conf?.mviewerstudio_version +
      '">\r\n',
    "<metadata>\r\n" + mv.createDublinCore(config) + "\r\n</metadata>\r\n",
    application,
    mapoptions,
    savedProxy,
    olscompletion,
    elasticsearch,
    searchparameters,
    baseLayers.join(" "),
    themes.join(" "),
    padding(0) + "</config>",
  ];
  return conf;
};

let previewAppsWithoutSave = (id, showPublish) => {
  if (config.relation && _conf.publish_url && showPublish) {
    const filePath = `${mv.getAuthentUserInfos("groupSlugName")}/${config.relation}`;
    const previewUrl = mv.produceUrl(filePath, true);
    return window.open(previewUrl, "mvs_vizualize");
  }
  const confXml = getConfig();
  if (!confXml || (confXml && !mv.validateXML(confXml.join("")))) {
    return alertCustom("XML invalide !", "danger");
  }
  if (!id || !config.isFile) {
    return alertCustom(mviewer.tr("msg.preview_no_save"), "danger");
  }
  return fetch(`${_conf.api}/${id}/preview`, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml",
    },
    body: confXml.join(""),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
    .then((data) => {
      const url = mv.produceUrl(data.file, config.relation && config.showPublish);
      const prevWindow = window.open(url, "mvs_vizualize");
      if (prevWindow) {
        prevWindow.focus();
        prevWindow.location.reload();
      }
    })
    .catch((err) => alertCustom(mviewer.tr("msg.xml_doc_invalid"), "error"));
};

const downloadXML = () => {
  fetch(`api/download/${config.id}`)
    .then((r) => r.json())
    .then((r) => {
      let link = document.createElement("a");
      link.download = r.name;
      link.href = _conf.mviewer_instance + r.url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      delete link;
    });
};

var saveTemplateToGetUrl = () =>
  new Promise((resolve, reject) => {
    let waitTemplateUrls = [];
    let themes = Object.keys(config.themes);
    themes.forEach((theme) => {
      let layers = config.themes[theme].layers.filter(
        (layer) => layer.templateFromGenerator
      );
      waitTemplateUrls = [
        ...waitTemplateUrls,
        ...layers.map((layer) => {
          return mv
            .saveTemplate(layer.id, layer.templateFromGenerator)
            .then((r) => r.json())
            .then((r) => {
              layer.templateFromGenerator = null;
              return {
                layer: layer,
                response: r,
              };
            });
        }),
      ];
    });
    Promise.all(waitTemplateUrls).then((values) => {
      values.forEach(({ layer, response }) => {
        let l = mv.getLayerById(layer?.id);
        let templateFullPath = `${response.filepath}`;
        l.generatorTemplateUrl = templateFullPath;
        l.useGeneratorTemplate = true;
        l.templateFromGenerator = "";
      });
      resolve(null);
    });
  });
var saveApplicationParameters = (close) => {
  saveTemplateToGetUrl().then(() => {
    saveApplicationsConfig(close);
  });
};

var saveAppWithPython = (exists, conf, url, close) => {
  return fetch(url, {
    method: exists ? "PUT" : "POST",
    headers: {
      "Content-Type": "text/xml",
    },
    body: conf.join(""),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
    .then((r) => {
      if (!close) {
        config.isFile = true;
        document.querySelector("#toolsbarStudio-delete").classList.remove("d-none");
        document.querySelector("#layerOptionBtn").classList.remove("d-none");
        mv.manageDraftBadge(config.relation);
      } else {
        config.isFile = true;
      }
      if (r.diff || !exists) {
        alertCustom(mviewer.tr("msg.file_saved_on_server"), "info");
      }
      if (!r.diff && exists) {
        alertCustom(mviewer.tr("msg.file_same_not_saved"), "success");
      }
    })
    .catch((err) => alertCustom(mviewer.tr("msg.save_failure"), "danger"));
};

var saveApplicationsConfig = (close, message = "") => {
  const conf = getConfig();

  if (!conf || !mv.validateXML(conf.join(""))) {
    return alertCustom(mviewer.tr("msg.xml_doc_invalid"), "danger");
  }
  // Save the map serverside
  const url = message ? `${_conf.api}?message=${message}` : _conf.api;
  mv.appExists(config.id, (r) => saveAppWithPython(r.exists, conf, url, close));
};

var addgeoFilter = function () {
  var layername = $(".layers-list-item.active").attr("data-layerid");
  map2.updateSize();
  draw = new ol.interaction.Draw({
    source: source,
    type: "Polygon",
  });
  draw.on("drawend", function (e) {
    source.clear();
    var currentFeature = e.feature; //this is the feature fired the event
    var layer = config.temp.layers[layername];
    var projGeom = e.feature
      .getGeometry()
      .clone()
      .transform("EPSG:3857", layer.projection);
    var format = new ol.format.WKT();
    var wktRepresenation = format.writeGeometry(projGeom);
    $("#frm-filter").val(
      mv.translateIntersectsFilter(
        layer.geometry,
        projGeom,
        wktRepresenation,
        layer.projection
      )
    );
    $("#filter_wizard").hide();
  });
  map2.addInteraction(draw);
};

var extractFeatures = function (fld, option) {
  var layerid = $(".layers-list-item.active").attr("data-layerid");
  var layer = config.temp.layers[layerid];
  let requestParams = {
    TYPENAME: layerid,
  };
  if (fld) {
    requestParams.PROPERTYNAME = fld;
  }
  let onSuccess = (data) => {
    ogc.getDictinctValues(data, fld, option);
  };

  ogc.getFeatures(layer.wfs_url, requestParams, onSuccess);
  if (option === "control") {
    $("#frm-attributelabel").val(fld);
  }
};

var loadApplicationParametersFromFile = function () {
  var file = document.getElementById("filebutton").files[0];
  if (file) {
    var reader = new FileReader();
    reader.readAsText(file, "UTF-8");
    reader.onload = function (evt) {
      fetch(`${_conf.api}/load`, {
        method: "POST",
        headers: {
          "Content-Type": "text/xml",
        },
        body: evt.target.result,
      })
        .then((r) => (r.ok ? r.text() : Promise.reject(r)))
        .then((xmlAsString) => $.parseXML(xmlAsString))
        .then((xml) => {
          let idApp = xml.getElementsByTagName("dc:identifier")[0]?.innerHTML;
          if (!idApp) {
            mv.parseApplication(xml);
            showStudio();
            return;
          }
          // control if ID already exists in studio register
          mv.appExists(idApp, (r) => {
            mv.parseApplication(xml, r.exists);
            showStudio();
          });
        })
        .catch((err) => {
          if (err?.status === 403) {
            return alertCustom(mviewer.tr("msg.creator_mismatch"), "danger");
          }
          if (err?.status === 400) {
            return alertCustom(mviewer.tr("msg.xml_doc_invalid"), "danger");
          }
          return alertCustom(mviewer.tr("msg.file_read_error"), "danger");
        });
    };
    reader.onerror = function (evt) {
      //alert(mviewer.tr('msg.file_read_error'));
      alertCustom(mviewer.tr("msg.file_read_error"), "danger");
    };
  }
};

var loadApplicationParametersFromRemoteFile = function (url) {
  // bug fix - clean all instances to avoid to dupplicate Sortable instance
  mv.sortableInstances.forEach((x) => x.destroy());
  mv.sortableInstances = [];
  const waitRequests = [
    fetch(`${_conf.api}/load?url=${encodeURIComponent(url)}`, {
      method: "GET",
      cache: "no-cache",
    })
      .then((r) => {
        return r.ok ? r.text() : Promise.reject(r);
      })
      .then((xmlAsString) =>
        new window.DOMParser().parseFromString(xmlAsString, "text/xml")
      ),
  ];
  waitRequests.push(
    fetch(_conf.api)
      .then((r) => {
        return r.ok ? r.json() : Promise.reject(r);
      })
      .then((r) => {
        return r.filter((app) => app.id == config.id);
      })
  );
  Promise.all(waitRequests)
    .then((values) => {
      const data = values[0];
      if (!data) return;
      mv.parseApplication(data, true);
      if (values[1]) {
        const appMeta = values[1][0];
        if (appMeta?.versions) {
          config.versions = appMeta.versions;
        }
      }
      showStudio();
      document.querySelector("#toolsbarStudio-delete").classList.remove("d-none");
      document.querySelector("#layerOptionBtn").classList.remove("d-none");
    })
    .catch((err) => {
      if (err?.status === 403) {
        return alertCustom(mviewer.tr("msg.creator_mismatch"), "danger");
      }
      return alertCustom(mviewer.tr("msg.retrieval_req_error"), "danger");
    });
};

var loadApplicationParametersFromWMC = function (url) {
  $.ajax({
    type: "GET",
    url: url,
    success: function (data) {
      mv.parseWMC(data);
      showStudio();
    },
    error: function (xhr, ajaxOptions, thrownError) {
      console.error("web map context (WMC) file retrieval failed", {
        xhr: xhr,
        ajaxOptions: ajaxOptions,
        thrownError: thrownError,
      });
      //alert(mviewer.tr('msg.retrieval_req_error'));
      alertCustom(mviewer.tr("msg.retrieval_req_error"), "danger");
    },
  });
};

var updateTheme = function (el) {
  var cls = $("#" + el.id + " option[value='" + el.value + "']").text();
  $(el)
    .removeClass()
    .addClass("form-control " + cls);
};

var setActiveProvider = function (el) {
  $(el).parent().parent().find(".active").removeClass("active");
  $(el).parent().addClass("active");
  updateProviderSearchButtonState();
};

var updateProviderSearchButtonState = function () {
  var active_provider_item = $("#providers_list").find(".active");
  if (active_provider_item) {
    $("#providers_dropdown").html(active_provider_item.text() + ' <span class="caret"/>');
    $("#search-message").text("");
    $("#search-message").hide();
    $("#provider_search_btn").prop("disabled", false);
  } else {
    $("#provider_search_btn").prop("disabled", true);
    $("#search-message").text(mviewer.tr("msg.select_provider"));
    $("#search-message").show();
  }
};

var addNewProvider = function (el) {
  var frm = $(el).closest("#addCatalogData");
  var url = frm.find("input.custom-url").val();
  var type = frm.find("select").val();
  var title = frm.find("input.custom-title").val();

  if (title && url) {
    $("#providers_list")
      .append(
        '<li><a onclick="setActiveProvider(this);" class="dropdown-item" data-providertype="' +
          type +
          '" data-provider="' +
          url +
          '" href="#">' +
          title +
          "</a></li>"
      )
      .trigger("click");
    frm.find("input.custom-url").val("");
    frm.find("input.custom-title").val("");
    updateAddProviderButtonState(el);
  }
};

var updateAddProviderButtonState = function (el) {
  var frm = $(el).closest("div");
  var url = frm.find("input.custom-url").val();
  var title = frm.find("input.custom-title").val();
  $("#add_provider_btn").prop("disabled", !(url && title));
};

// Set translation tool, using i18next
// see http://i18next.com/docs/
// the ?lang parameter is used to set the locale
var url = new URL(location.href);
var lang = url.searchParams.get("lang");
if (lang == null) {
  lang = "fr";
}
var _configureTranslate = function (dic) {
  mviewer.lang = {};
  //load i18n for all languages availables
  Object.entries(dic).forEach(function (l) {
    mviewer.lang[l[0]] = i18n.create({ values: l[1] });
  });
  if (mviewer.lang[lang]) {
    mviewer.tr = mviewer.lang[lang];
    _elementTranslate("body");
    mviewer.lang.lang = lang;
    _initTooltip(true);
  } else {
    console.log("langue non disponible " + lang);
  }
};

var _initTooltip = (translate) => {
  // Display tooltip bootstrap
  let tooltipTriggerList = document.querySelectorAll('[data-bs-toggle="tooltip"]');
  let tooltipList = [...tooltipTriggerList].map((tooltipTriggerEl) => {
    if (translate && mviewer?.tr) {
      let key = tooltipTriggerEl.getAttribute("data-bs-title");
      tooltipTriggerEl.setAttribute("data-bs-title", mviewer.tr(key));
    }
    new bootstrap.Tooltip(tooltipTriggerEl);
  });
  tooltipTriggerList = null;
  tooltipList = null;
};

var _initTranslate = function () {
  mviewer.tr = function (s) {
    return s;
  };
  if (lang) {
    var defaultFile = "mviewerstudio.i18n.json";
    $.ajax({
      url: defaultFile,
      dataType: "json",
      success: _configureTranslate,
      error: function () {
        console.log("Error: can't load JSON lang file!");
        _initTooltip();
      },
    });
  }
};

/**
 * Translate DOM elements
 * @param element String - tag to identify DOM elements to translate
 */

var _elementTranslate = function (element) {
  // translate each html elements with i18n as attribute
  //var htmlType = ["placeholder", "title", "accesskey", "alt", "value", "data-original-title"];
  // Removed "value", because if prevents you from translating drop-down select boxes
  var htmlType = ["placeholder", "title", "accesskey", "alt", "data-original-title"];
  var _element = $(element);
  _element.find("[i18n]").each((i, el) => {
    let find = false;
    let tr = mviewer.lang[lang]($(el).attr("i18n"));
    htmlType.forEach((att) => {
      if ($(el).attr(att) && tr) {
        $(el).attr(att, tr);
        find = true;
      }
    });
    if (!find && $(el).text().indexOf("{{") === -1) {
      $(el).text(tr);
    }
  });
  var ret = element === "body" ? true : _element[0].outerHTML;
  return ret;
};

$("#mod-featuresview").on("hidden.bs.modal", function () {
  var option = $(this).attr("data-bs-target");
  var target = "";
  if (option === "source") {
    target = "#source_fields_tags";
  }
  if (option === "control") {
    target = "#control_fields_tags";
  }
  $("#distinct_values a.active").each(function (id, fld) {
    $(target).tagsinput("add", $(fld).text());
  });
});

$('a[data-bs-target="#geo_filter"]').on("shown.bs.tab", function (e) {
  addgeoFilter();
});

$(".checkedurl").change(mv.checkURL);

$("#mod-importfile").on("shown.bs.modal", function () {
  document.getElementById("liste_applications").innerHTML = "";
  mv.getListeApplications();
});

var uploadSldFileToBackend = function (e) {
  var reader = new FileReader();
  e.files[0].text().then(function (sldFile) {
    const url = _conf.store_style_service;
    $.ajax(url, {
      data: sldFile,
      method: "POST",
      processData: false,
      contentType: "text/plain",
      success: function (data) {
        // this final URL need to be reachable via geoserver which will fetch the SLD and apply it to the layer.
        var finalUrl = "";
        if (_conf.mviewer_instance.startsWith("http")) {
          finalUrl = _conf.mviewer_instance + data.filepath;
        } else {
          finalUrl = window.location.origin + _conf.mviewer_instance + data.filepath;
        }
        $("#frm-sld").val(finalUrl);
      },
      error: function () {
        //alert(mviewer.tr('msg.retrieval_req_error'));
        alertCustom(mviewer.tr("msg.retrieval_req_error"), "danger");
      },
    });
  });
};

// Press Enter to search data
$("#input-ogc-filter").keypress(function (event) {
  var keycode = event.keyCode ? event.keyCode : event.which;
  if (keycode == "13") {
    mv.search();
  }
  event.stopPropagation();
});
