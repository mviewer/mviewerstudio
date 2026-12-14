Configurer les référentiels Grist
==================================

Les référentiels se configurent dans ``app_conf.grist.grist_referentials`` de ``src/static/config.json``.

Format des géométries de jointure
---------------------------------

Le paramètre ``join_geom_format`` définit le format des colonnes géométriques :

* ``geojson`` : valeur par défaut si le paramètre est absent.
* ``wkt`` : géométrie écrite au format WKT.

Le serveur applique le format configuré ; l’assistant de localisation ne propose pas de choix de format.
Une autre valeur provoque une erreur avant lecture ou écriture dans Grist.
Les centroïdes utilisent le même format que le support principal.
Le paramètre ne modifie pas une sortie numérique X/Y.

.. code-block:: json

   {
     "label": "Communes",
     "layer_url": "https://sig.example.org/geoserver/GCS",
     "layer_name": "GCS:CONTOURS_COMMUNE_IDF",
     "join_field": "CODE_INSEE",
     "join_geom_format": "geojson",
     "srs": "EPSG:2154",
     "geometry_field_name": "GEOMETRY"
   }

Pour une sortie WKT, remplacer ``"join_geom_format": "geojson"`` par ``"join_geom_format": "wkt"``.
Le nom XML ``geojsonField`` désigne la colonne géométrique dans les deux cas.

Guide utilisateur : :doc:`../doc_user/grist`. Connexion et proxys : :doc:`proxy`.
