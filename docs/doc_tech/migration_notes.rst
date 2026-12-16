

.. Authors :
.. mviewer team

.. _migration_notes:

Notes de migration
==================================

Passer de v4.3.1 à v4.4
~~~~~~~~~~~~~~~~~~~~~~

Cette version ajoute la connexion à Keycloak, notamment en OIDC directement depuis mviewerstudio avec Authlib. Il s'agit d'une nouvelle possibilité à configurer selon :ref:`how_to_keycloak`, et non d'une migration d'une intégration Keycloak existante dans mviewerstudio. Les parcours ci-dessous concernent les installations utilisant geOrchestra ou fonctionnant auparavant sans authentification.

Répertoire des sessions
----------------------

Par défaut, les sessions sont stockées dans ``/var/lib/mviewerstudio/sessions``. Si mviewerstudio ne peut pas lire et écrire dans ce répertoire, définissez la variable d'environnement ``SESSION_FILE_DIR`` avec le chemin d'un autre répertoire accessible en lecture et en écriture par l'utilisateur qui exécute mviewerstudio.

Migrer une installation utilisant déjà geOrchestra
-------------------------------------------------

Vous utilisez déjà mviewerstudio derrière geOrchestra Gateway ou le security-proxy historique ? Vous pouvez conserver cette authentification avec cette version. Il n'est pas nécessaire de passer à une connexion directe à Keycloak : geOrchestra continue de gérer la connexion et les autorisations, et mviewerstudio lit l'identité transmise par le proxy.

1. **Sauvegarder et conserver les paramètres existants**

Sauvegardez les brouillons, les publications et leurs dépôts Git, ainsi que ``src/static/config.json``, les variables du backend et les règles du proxy. Conservez les chemins de stockage, la valeur de ``DEFAULT_ORG`` et les informations d'organisation transmises par geOrchestra pour retrouver les projets dans leur organisation habituelle.

Appliquez aussi les étapes de mise à jour correspondant à votre version de départ ci-dessous. Si vous passez de Gunicorn/systemd à Docker, suivez également la procédure de migration de :ref:`install_docker`.

2. **Vérifier la configuration de l'authentification geOrchestra**

Lors de la migration, les variables ``MVIEWERSTUDIO_AUTH_MODE`` et ``MVIEWERSTUDIO_AUTH_TYPE`` permettent de préciser comment cette version reçoit l'identité utilisateur. Pour geOrchestra, les valeurs par défaut (``auto`` et ``georchestra``) sélectionnent déjà le mode proxy : leur ajout n'est donc pas obligatoire. Nous recommandons néanmoins de les renseigner explicitement comme ci-dessous pour rendre la configuration lisible.

Le mode ``proxy`` signifie que mviewerstudio fait confiance à l'identité transmise par geOrchestra Gateway ou le security-proxy historique. Il ne nécessite pas l'installation d'oauth2-proxy.

Exemple de configuration dans l'environnement du backend Python :

.. code-block:: sh

    MVIEWERSTUDIO_AUTH_MODE=proxy
    MVIEWERSTUDIO_AUTH_TYPE=georchestra
    MVIEWERSTUDIO_URL_PATH_PREFIX=mviewerstudio

Adaptez le préfixe à l'URL de votre installation. Avec systemd, ajoutez ces valeurs sous la forme ``Environment="VARIABLE=valeur"`` dans la section ``[Service]``, puis rechargez la configuration systemd et redémarrez mviewerstudio.

Avec Docker Compose, reprenez-les dans la section ``environment`` du service mviewerstudio, puis recréez le conteneur :

.. code-block:: yaml

    environment:
      - MVIEWERSTUDIO_AUTH_MODE=proxy
      - MVIEWERSTUDIO_AUTH_TYPE=georchestra
      - MVIEWERSTUDIO_URL_PATH_PREFIX=mviewerstudio

Les variables ``MVIEWERSTUDIO_AUTHLIB_*`` ne sont pas nécessaires, même si votre Gateway utilise Keycloak en amont. Ne sélectionnez pas le mode ``public`` pour contourner un problème de connexion.

3. **Reprendre le routage, les en-têtes et les règles d'accès**

Conservez l'accès à mviewerstudio à travers geOrchestra et adaptez la cible du routage si l'adresse ou le port du backend change. Vérifiez la transmission de ``sec-username``, ``sec-firstname``, ``sec-lastname``, ``sec-org`` et ``sec-roles`` ; le détail figure dans :ref:`how_to_georchestra`.

En mode proxy, cette version exige une identité authentifiée : sans identifiant transmis, une API protégée renvoie ``401``. Les restrictions par rôle restent à configurer dans la Gateway ou le security-proxy. Le backend doit être accessible uniquement par ce proxy de confiance, afin qu'un client ne puisse pas lui transmettre directement de faux en-têtes d'identité.

Si des en-têtes OIDC contenant un identifiant sont également transmis, ils sont prioritaires sur les en-têtes ``sec-*``. Vérifiez que cette priorité ne modifie pas l'identité ou l'organisation attendue.

4. **Reprendre la déconnexion geOrchestra**

Dans l'objet ``app_conf`` de ``src/static/config.json``, renseignez ``logout_url`` avec l'URL de déconnexion de votre Gateway ou de votre security-proxy. Les paramètres ``OAUTH2_PROXY_*`` ne configurent pas la déconnexion geOrchestra. Sans URL adaptée, la déconnexion de mviewerstudio peut laisser la session geOrchestra active.

5. **Valider avant la remise en service**

- Connectez-vous via geOrchestra et vérifiez que ``/mviewerstudio/api/user`` renvoie ``auth_mode=proxy`` avec l'identifiant, l'organisation et les rôles habituels (adaptez le préfixe si nécessaire).
- Vérifiez la présence des projets existants, puis l'ouverture, l'enregistrement et la publication d'un projet de test.
- Vérifiez qu'un visiteur non connecté doit s'authentifier et qu'un compte sans les rôles autorisés est bloqué par le proxy.
- Vérifiez que le backend n'est pas accessible directement depuis le réseau des utilisateurs.
- Déconnectez-vous depuis mviewerstudio et vérifiez que la session geOrchestra est bien terminée.

Migrer une installation auparavant sans authentification
-------------------------------------------------------

Votre installation permettait d'utiliser mviewerstudio sans se connecter ? Lors du passage à cette version, choisissez explicitement le mode d'authentification. Sans configuration particulière, les valeurs par défaut sélectionnent le mode proxy geOrchestra. En l'absence de proxy transmettant une identité authentifiée, les API protégées renvoient alors ``401`` : l'accès anonyme doit être activé explicitement si vous souhaitez le conserver.

1. **Sauvegarder les données et la configuration**

Sauvegardez les brouillons, les publications et leurs dépôts Git, les variables du backend et ``src/static/config.json``. Conservez les chemins de stockage et surtout votre valeur de ``DEFAULT_ORG`` : la remplacer par une valeur d'exemple peut faire apparaître une autre organisation et masquer les projets existants dans l'interface.

2. **Choisir la protection de l'installation**

La solution recommandée pour une instance partagée ou exposée sur Internet est de mettre en place une authentification avec Authlib ou un reverse-proxy, selon :ref:`authentification`. Si vous choisissez cette solution, vérifiez la correspondance des organisations et des propriétaires des anciens projets anonymes avec les nouveaux comptes avant la remise en service ; la connexion avec un compte personnel ne réattribue pas automatiquement ces projets.

Si vous devez conserver le fonctionnement anonyme pour des essais locaux ou une démonstration isolée, sélectionnez explicitement le mode public dans l'environnement du backend :

.. code-block:: sh

    MVIEWERSTUDIO_AUTH_MODE=public

Avec systemd, ajoutez ``Environment="MVIEWERSTUDIO_AUTH_MODE=public"`` dans la section ``[Service]``, puis rechargez la configuration systemd et redémarrez mviewerstudio. Avec Docker Compose, ajoutez cette variable à la section ``environment`` du service mviewerstudio, puis recréez le conteneur :

.. code-block:: yaml

    environment:
      - MVIEWERSTUDIO_AUTH_MODE=public

Il n'est pas nécessaire de définir ``MVIEWERSTUDIO_AUTH_TYPE`` pour ce parcours : le mode explicite ``public`` est prioritaire. Les visiteurs continuent d'utiliser le compte partagé ``anonymous`` et l'organisation définie par ``DEFAULT_ORG``.

.. warning::

   **Conserver une instance sans authentification est fortement déconseillé.** Elle reste exposée aux modifications malveillantes, à la saturation de l'espace disque et à la dégradation des performances. Protégez au minimum son accès par un pare-feu limitant les IP autorisées ou par une authentification HTTP Apache via ``.htaccess`` avec HTTPS. Cette protection doit couvrir l'éditeur et les API, sans accès direct au backend permettant de la contourner. Les risques et précautions sont détaillés dans :ref:`authentification`.

3. **Valider avant la remise en service**

- Depuis un poste autorisé, vérifiez que ``/mviewerstudio/api/user`` renvoie ``auth_mode=public``, le compte ``anonymous`` et l'organisation attendue (adaptez le préfixe à votre installation).
- Vérifiez la présence des projets existants, puis l'ouverture, l'enregistrement et la publication d'un projet de test.
- Depuis un accès non autorisé par le pare-feu ou sans les identifiants HTTP requis, vérifiez que l'éditeur et les API sont inaccessibles.
- Si vous avez choisi une authentification individuelle, vérifiez plutôt l'identité, l'organisation et les droits des comptes de test, ainsi que l'accès aux anciens projets.

Passer de v4.3.0 à v4.3.1
~~~~~~~~~~~~~~~~~~~~~~~~~

Cette version ajoute un contrôle dans mviewerstudio pour vérifier les droits d'édition de la configuration à partir des informations de connexion de l'utilisateur (headers).
Les requêtes passent donc par le backend Python mviewerstudio, qui se charge d'appeler le fichier de configuraton XML. 

Les points 1 et 2 sont donc liés à cette modification de sécurité et aux appels réalisés par python.

1. **Gestion d'un certificat local**

Si vous utilisez un certificat sur votre poste/serveur, il est possible que vous deviez faire la manipulation suivante, sinon l'édition des projets précédents ne sera pas possible.

Une fois la .venv lancée, modification du fichier /.venv/lib/python3.9/site-packages/certifi/cacert.pem et copie de votre certificat (entre les balise BEGIN et END), exemple : 

.. code-block:: sh

       #subject=DC = fr, DC = cr-bretagne, CN = cr-bretagne Root CA
       #issuer=DC = fr, DC = cr-bretagne, CN = cr-bretagne Root CA
       -----BEGIN CERTIFICATE-----
       XXXX
       XXX
       -----END CERTIFICATE-----

2. **Proxy serveur**

Si vous utilisez un proxy, il est nécessaire de le renseigner dans les variables d'environnement gunicorn (python). 
Par exemple avec un déploiement sans docker, vous dvez modifier le fichier de service gunicorn dans /etc/systemd/system/.

Rajoutez ensuite les variables selon vos besoins : 

.. code-block:: sh

       Environment="HTTP_PROXY=http://proxy.exemple.fr:3128"
       Environment="HTTPS_PROXY=http://proxy.exemple.fr:3128"
       Environment="NO_PROXY=localhost,127.0.0.1"


3. **Docker : utilisateur et permissions des volumes**

Dans ``docker/Dockerfile``, les arguments ``UID`` et ``GID`` valent par défaut ``999``.

Ll'utilisateur du conteneur utilise donc les identifiants ``999:999``. Ils sont à présent personnalisables au build de l'image via ``--build-arg UID=...`` et ``--build-arg GID=...``.
Docker Compose utilisera maintenant ``1000:1000`` par défaut, au build ou runtime (lancement du conteneur).

Comment faire lors passage de v4.3.4 à v4.4.0 si vous souhaitez conserver les identifiants ``999:999`` ?

Pour conserver les identifiants ``999:999`` ajoutez ces valeurs dans le fichier ``.env``, y compris avec une image téléchargée sans reconstruction :

.. code-block:: sh

       MVIEWERSTUDIO_UID=999
       MVIEWERSTUDIO_GID=999

Les permissions des volumes doivent être préparées manuellement avant le démarrage : le conteneur ne modifie pas leurs propriétaires ni leurs droits.

Les commandes de préparation et le cas d'utilisation avec un SFTP sont documentés dans les guides Docker de la documentation :

- `Français — configuration et permissions
  <https://github.com/mviewer/mviewerstudio/blob/master/docker/README.fr.md#permissions-docker-à-préparer-manuellement>`_
- `English — configuration and permissions
  <https://github.com/mviewer/mviewerstudio/blob/master/docker/README.en.md#manual-docker-permissions>`_

4. **Organisation des README**

Les fichiers ``README.md`` à la racine du dépôt et dans ``docker/`` orientent
désormais vers les versions ``README.fr.md`` et ``README.en.md``.
Les instructions détaillées propres à Docker sont regroupées dans ``docker/``.


Passer de v4.2.x à v4.3.0
~~~~~~~~~~~~~~~~~~~~~~~~~

1. **Suppression du PHP**

Comme annoncé, le backend PHP a été supprimé au profit du backend Python.
Il n'est donc plus nécessaire d'installer PHP et de configurer le backend PHP pour faire fonctionner mviewerstudio.

.. warning::

    Qu'est-ce qu change ?

    - Le backend PHP n'est plus supporté.
    - Le frontend appelle uniquement l'API Python.
    - Les brouillons, publications et versions reposent sur le backend Python.
    - Les anciens XML issus du mode PHP ne sont pas directement exploitables comme des applications Python versionnées. Il faut les réimporter manuellement dans mviewerstudio avec le backend python.

Il est donc fortement conseillé de migrer vers le backend Python pour bénéficier des dernières fonctionnalités et des correctifs de sécurité.

2. **Modification de la gestion des fichiers static**

Suite à la suppression de PHP, tous les fichiers static sont désormais gérés par le backend Python (gunicorn / Flask).

- Le backend est localisé dans `/src`
- Les fichiers static sont localisés dans `/src/static`
- Le fichier de configuration du frontend est localisé dans `/src/static/config.json`

Autrefois, les fichiers static étaient à la racine du projet et devaient être copiés vers le répertoire static du backend choisi.
Cette modification n'est donc plus à faire.

Il en est de même pour la configuration du frontend qui est à modifier directement dans `/src/static/config.json`

3. **Impact sur l'installation**

La procédure d'installation a été simplifiée puisque le backend PHP n'existe plus et que seules les ressources associées à Python restent dans le code source.

4. **Impact sur le service gunicorn**


Pour migrer vers cette nouvelle version, il est nécessaire de modifier le fichier mviewerstudio.service en utilisant les nouveaux chemins d'accès pour : 

- WorkingDirectory - Doit pointer vers le répertoire où mviewerstudio est installé
- ExecStart - l'argument WSGI/ASGI (application target) de gunicorn doit être modifié pour pointer vers l'emplacement du module python et l'objet associé (`src.app:app` par défaut). 

5. **Processus à partir d'une installation existante**

.. warning::

    Vous ne devez avoir aucune modification dans le code source du projet (répertoire ISO avec la branche master).


.. warning::

    Faites une copie des fichiers mviewerstudio.service et config.json avant de faire la migration.


Exécuter ces commandes : 

.. code-block:: sh

       cd /path/to/mviewerstudio
       git pull
       # Vérifiez que vous êtes bien sur la branche master


Modifiez maintenant le contenu du fichier `mviewerstudio.service` en s'aidant de la page :ref:`install_python`).

Modifiez enfin le fichier de configuration du frontend `src/static/config.json` pour adapter les paramètres à votre installation (reprenez votre fichier précédent).

6. **Impact sur les cartes mviewer créées à partir de mviewerstudio**

Aucun impact.

Passer de v4.1 à v4.2
~~~~~~~~~~~~~~~~~~~~~~

Suite aux modifications du backend pour afficher plus de logs, il est nécessaire de modifier le fichier mviewerstudio.service en ajoutant les options StandardOutput et StandardError comme ici :
https://mviewerstudio.readthedocs.io/fr/stable/doc_tech/install_python.html#creation-du-service-et-activation-du-service


Passer de v3.9.x à v4.x
~~~~~~~~~~~~~~~~~~~~~~

La version 4 de mviewerstudio propose un nouveau backend Python afin de disposer d'un système de stockage et de versionnement des configurations.
Le stockage est notamment possible par organisation (seulement compatible security-proxy geOrchestra pour la version 4).

Un utilisateur d'une organisation A ne pourra également pas modifier une carte qui ne lui appartient pas. Il pourra cependant voir toutes les cartes des utilisateurs du même organisme.
Si vous ne disposez pas de système d'authentification, cette version propose par défaut d'inclure tous les utilisateurs (dit Anonymes) dans un groupe Public (nom modifiables dans les paramètres).

Pour avoir une vision détaillée des nouveautés, nous vous invitons à consulter la documentation utilisateur et la note de release GitHub.

1. **Compatibilité des XML**

La version 4 utilise des propriétés et des informations du XML rajoutées par le backend Python de mviewerstudio v4.
Ces XML sont notamment versionnés et non dupliqués à chaque modification.
Les XML réalisés avec la version de mviewerstudio < 4 ne sont pas compatibles avec le backend Python de la v4.

2. **Migration vers le backend Python**

Le backend Python est désormais l'unique backend maintenu. Les XML issus des versions antérieures doivent donc être réimportés puis réenregistrés pour bénéficier du stockage, du versionnement et de la publication.

3. **Migrer vos XML manuellement**

Si vous souhaiter utiliser le backend Python, mais que vous désirez conserver vos XML, il sera nécessaire de les réimporter unitairement en ouvrant le XML ``Depuis un ordinateur``.
Vous devrez donc ouvrir le fichier afin de le re sauvegarder avec les informations nécessaires pour le bon fonctionnement de la v4.
