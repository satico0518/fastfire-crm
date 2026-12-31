# Fast Fire CRM

## Descripción

Fast Fire CRM es un sistema de gestión de relaciones con clientes (CRM) desarrollado para empresas, enfocado en la administración de tareas, proyectos, usuarios y procesos de compra. Construido con tecnologías modernas como React y TypeScript, utiliza Firebase para autenticación y base de datos en tiempo real, proporcionando una experiencia fluida y escalable.

El proyecto sigue una arquitectura modular con separación clara de responsabilidades, utilizando Zustand para gestión de estado, servicios estáticos para operaciones con Firebase, y componentes reutilizables con Material-UI.

## Características Principales

- **Autenticación y Autorización**: Sistema de login basado en Firebase con roles de acceso ('TYG', 'ADMIN', 'PURCHASE', 'PROVIDER').
- **Gestión de Tareas**: Creación, edición y seguimiento de tareas con prioridades (LOW/NORMAL/HIGH/URGENT), estados (TODO, IN_PROGRESS, BLOCKED, DONE) y historial.
- **Administración de Proyectos**: Manejo de proyectos con presupuesto, ubicación, líder y colaboradores.
- **Módulo de Compras**: Gestión de licitaciones, stock y órdenes de compra para gerentes de adquisiciones.
- **Interfaz de Usuario**: UI responsiva con tablas dinámicas (MUI DataGrid), formularios modales, notificaciones globales y navegación por roles.
- **Sincronización en Tiempo Real**: Actualizaciones automáticas desde Firebase Realtime Database.
- **Grupos de Trabajo**: Soporte multi-tenant con workgroups para organización por equipos.
- **Integraciones**: Cloudinary para uploads de imágenes, XLSX para exportación a Excel, y dayjs para manejo de fechas.

## Pila Tecnológica

- **Frontend**: React 18.3.1 con TypeScript 5.5.3
- **Herramienta de Build**: Vite 7.3.1
- **Gestión de Estado**: Zustand 5.0.0-rc.2 (con persistencia y devtools)
- **Backend/Base de Datos**: Firebase (Autenticación + Realtime Database)
- **Framework UI**: Material-UI (MUI) v6.1.3 con MUI X (DataGrid, DatePickers)
- **Formularios**: React Hook Form 7.53.0
- **Enrutamiento**: React Router v6.27.0
- **Estilos**: SCSS con Emotion CSS-in-JS
- **Pruebas**: Jest 30.3.0, React Testing Library
- **Linting**: ESLint con soporte TypeScript
- **Otras**: UUID para IDs, react-color para selectores de color, dayjs para fechas, XLSX para Excel

## Arquitectura

### Estructura de Directorios

```
src/
├── App.tsx, main.tsx              # Puntos de entrada
├── router/
│   ├── AppRouter.tsx              # Definición de rutas
│   └── ProtectedRoute.tsx         # Guardia de autenticación
├── pages/                         # Páginas por funcionalidad
│   ├── login/                     # Autenticación
│   ├── home/                      # Dashboard
│   ├── administrator/             # Panel de admin (usuarios, proyectos)
│   ├── purchasing-manager/        # Gestión de compras
│   ├── tasks-groups/              # Tareas por grupos
│   └── tasks-by-group/            # Vista de tareas agrupadas
├── components/                    # Componentes reutilizables
│   ├── header/, menu/, modal/     # UI global
│   ├── table/                     # Tablas de datos
│   ├── *-form/                    # Formularios específicos
│   └── dialogs/, multi-select/    # Componentes auxiliares
├── stores/                        # Gestión de estado con Zustand
│   ├── auth/                      # Estado de autenticación
│   ├── ui/                        # Estado global UI
│   ├── tasks/, projects/, users/  # Estados por dominio
│   └── stock/, tags/, cities/     # Estados adicionales
├── services/                      # Servicios estáticos para Firebase
│   ├── auth.service.ts            # Login/registro
│   ├── task.service.ts            # CRUD de tareas
│   ├── project.service.ts         # Gestión de proyectos
│   └── otros servicios por entidad
├── firebase/                      # Configuración de Firebase
├── interfaces/                    # Definiciones TypeScript
└── utils/                         # Utilidades
```

### Patrones y Convenciones

- **Gestión de Estado**: Stores modulares con Zustand, hooks `useXxxStore`, persistencia opcional.
- **Capa de Servicios**: Clases estáticas con métodos CRUD, respuesta consistente `ServiceResponse`.
- **Componentes**: Funcionales con hooks, organizados por feature.
- **Tipado**: TypeScript estricto con interfaces en `/interfaces/`.
- **Estilos**: SCSS + sx prop de MUI.
- **Flujo de Datos**:
  ```
  Acción del Usuario → Llamada a Servicio → Operación Firebase → Actualización de Store → Re-render
  ```
- **Autenticación**: Firebase Auth + validación en DB, rutas protegidas con ProtectedRoute.

### Puntos de Extensión

Para nuevas funcionalidades:
- Agregar store en `/stores/xxx/`, servicio en `/services/xxx.service.ts`, página en `/pages/xxx/`.
- Nuevas entidades: Interfaz en `/interfaces/`, servicio CRUD, store correspondiente.
- Sincronización real: Usar `onValue()` en métodos `loadXxx()` del store.
- Permisos: Verificar `user.permissions` en componentes.

## API/Endpoints

El proyecto utiliza servicios estáticos para interactuar con Firebase. No hay endpoints REST tradicionales, sino operaciones directas con la base de datos. Métodos principales:

- **AuthService**:
  - `signIn(email, password)`: Inicio de sesión.
  - `signUp(userData)`: Registro de usuario.
  - `signOut()`: Cierre de sesión.

- **TaskService**:
  - `createTask(taskData)`: Crear tarea.
  - `updateTask(id, updates)`: Actualizar tarea.
  - `deleteTask(id)`: Eliminar tarea.
  - `getTasksByWorkgroup(workgroupId)`: Obtener tareas por grupo.

- **ProjectService**:
  - `createProject(projectData)`: Crear proyecto.
  - `getProjects()`: Listar proyectos.
  - `updateProject(id, updates)`: Actualizar proyecto.

- **UserService**:
  - `getUsers()`: Listar usuarios.
  - `updateUser(id, updates)`: Actualizar usuario.

- **PurchaseService**:
  - `createLicitacion(data)`: Crear licitación.
  - `getStock()`: Obtener inventario.

Todos los métodos devuelven `ServiceResponse { result: "OK"|"ERROR", message?, errorMessage? }`.

## Módulo de cotizaciones

Página `/cotizaciones`, con el permiso `QUOTES` (los administradores también entran). El navegador no lee ni escribe estos datos en Firebase: todo pasa por la función `POST /api/quotes` (`netlify/functions/quotes.ts`), que valida la sesión, los permisos, los consecutivos y la aprobación.

**Aprobación.** Aprueba quien solicitó la cotización, si no fue también quien pidió la aprobación. En ese caso, o si tiene descuento, solo la aprueba un administrador. Un administrador aprueba el borrador directamente. Un borrador eliminado sale de la lista, pero su consecutivo no se reutiliza y queda en el control.

**Notas.** Cada cotización tiene un campo opcional para acuerdos con ese cliente. Se escribe en el borrador, lo ve quien aprueba y sale en el PDF y el Excel después de los totales. Una versión corregida las conserva.

- `src/utils/quotes/`: reglas puras (coincidencias, precios, estados, correo, PDF).
- `netlify/lib/`: acceso a datos, lectura de solicitudes, Excel e IA.
- Nodos en la base: `quoteConfig`, `quoteCatalog`, `quotePrices`, `quotes`, `quoteIndex`, `quoteCounters`. Las tareas van en `tasks`.

**Puesta en marcha**

1. En Netlify, define las variables del bloque de cotizaciones de `.env.example`. `VITE_FIREBASE_DATABASE_URL` y `VITE_FIREBASE_PROJECT_ID` deben estar disponibles también para las funciones.
2. En las reglas de Firebase, niega la lectura y escritura del cliente en los nodos `quote*`. Una regla `auth != null` en la raíz los dejaría abiertos, porque las reglas de la raíz se heredan.
3. Asigna el permiso Cotizaciones a los usuarios.
4. En Parámetros, escribe y confirma AIU e IVA (el AIU arranca en 0), el último consecutivo, el grupo de las tareas, los textos de cada tipo de cotización y los datos de la empresa. Esos datos no van en el código, porque el repositorio es público.
5. En Catálogo, carga el listado. La fecha de los precios viene con la de hoy; cámbiala si son de otro día. La fecha escrita en el título de la hoja no se usa.

**Listado de precios.** El archivo de la empresa se lee en el navegador (pesa más de lo que recibe una función) y el servidor interpreta las filas en `netlify/lib/catalog.ts`. Se cargan las hojas visibles cuyo título de columna de venta es el incremento; las ocultas y los formatos se informan y no se cargan. Los precios de este listado ya incluyen IVA (`ivaIncluded`) y no se les suma otra vez; los de un archivo sencillo o escritos a mano, sí, salvo que se marque lo contrario. En obra el IVA va sobre la utilidad. Si un producto tiene precio por metro lineal, se cotiza por metro. Los códigos con número de fila se ignoran, porque cambian al ordenar la hoja.

**Formatos.** El Excel sigue la plantilla GN FO 03 y el PDF la carta GN FO 2.1. Los ítems se agrupan por capítulo. El consecutivo es continuo: `1234/31-12-2026` y, en su primer cambio, `1234-1/31-12-2026`.

**Topes de IA.** El servidor cuenta las lecturas del mes y se detiene en el tope de Parámetros (100 por defecto, 0 la apaga). Cada archivo admite 4 MB y cada lectura 50.000 tokens de entrada y 16.000 de salida. Sin cupo se sigue cotizando desde Excel o texto con un ítem por línea.

**Formulario público de solicitudes.** Está en `/solicitar-cotizacion/` y es una página aparte (`src/publico/`): no carga Firebase, la sesión ni las rutas del CRM, y `aislamiento.test.ts` lo comprueba. Solo envía datos a `POST /api/quote-request`, que devuelve un número de radicado. Las solicitudes llegan a la pestaña Solicitudes y crean una tarea.

- Admite 3 archivos (Excel, CSV, PDF o imagen) y 4 MB en total. Se revisa que el contenido corresponda a la extensión y se guardan en Netlify Blobs, separados por proyecto de Firebase.
- Autocompletado: si está encendido en Parámetros, `GET /api/quote-products?q=` devuelve hasta 20 nombres del catálogo con su unidad. Nunca devuelve precios, códigos, marcas ni proveedores. Los nombres quedan públicos.
- Topes por día: 20 solicitudes por conexión y 150 en total. No usa la IA: un PDF o una foto solo se lee con IA cuando alguien del equipo lo pide.
- Se abre o se cierra en Parámetros.

> **Obligatorio antes de publicar en producción o compartir el enlace con clientes:** hacer la revisión de seguridad pendiente. Incluye las reglas de Firebase, los formatos públicos que ya existían y la creación de usuarios nuevos.
>
> - [ ] Reglas de Firebase revisadas
> - [ ] Formatos públicos existentes revisados
> - [ ] Creación de usuarios revisada
> - [ ] Texto de autorización de datos aprobado por la empresa
> - [ ] Validación por rol: definir quién sube el listado completo y quién cambia precios (hoy, cualquiera con acceso a Cotizaciones)

**Ambiente de pruebas.** Necesita su propio proyecto de Firebase, porque el CRM escribe directo en la base que indiquen las variables `VITE_FIREBASE_*`:

1. Crea el proyecto con Authentication (correo y contraseña, y anónimo) y Realtime Database, y pega las reglas de `pruebas/reglas-firebase.json`.
2. En Netlify, da a las variables `VITE_FIREBASE_*` y `FIREBASE_SERVICE_ACCOUNT` un valor propio para la rama `test` y para las vistas previas. Los valores entran al compilar: vuelve a publicar después de cambiarlos.
3. Crea usuarios y datos ficticios con `node pruebas/sembrar.mjs <clave.json> <url-de-la-base> <id-del-proyecto>`. Se detiene si la base ya tiene datos.
4. En Catálogo, carga `pruebas/catalogo-ficticio.csv`.

La función se niega a trabajar si la cuenta de servicio, la base y `VITE_FIREBASE_PROJECT_ID` no son del mismo proyecto.

En local, `npm run dev` no ejecuta las funciones: usa `netlify dev`.

**Pruebas:** `npm test` cubre la interfaz y `npm run test:netlify` el servidor.

## Instalación

1. Clona el repositorio:
   ```bash
   git clone <url-del-repo>
   cd fast-fire-crm
   ```

2. Instala dependencias:
   ```bash
   npm install
   ```

3. Configura Firebase:
   - Crea un proyecto en Firebase Console.
   - Habilita Authentication y Realtime Database.
   - Copia las credenciales a `src/firebase/firebase.config.ts`.

4. Ejecuta en desarrollo:
   ```bash
   npm run dev
   ```

5. Construye para producción:
   ```bash
   npm run build
   ```

## Uso

- **Login**: Accede con credenciales de usuario.
- **Dashboard**: Vista general en `/home`.
- **Tareas**: Gestiona en `/tasks` o `/tasksbygroup`.
- **Admin**: Panel en `/admin` para usuarios y proyectos (requiere rol ADMIN).
- **Compras**: Módulo en `/purchasing-manager` (rol PURCHASE).

## Estructura del Proyecto

Ver [src/](src/) para la implementación completa. Archivos clave:
- [src/stores/](src/stores/) - Gestión de estado.
- [src/services/](src/services/) - Lógica de negocio.
- [src/interfaces/](src/interfaces/) - Tipos TypeScript.
- [src/router/AppRouter.tsx](src/router/AppRouter.tsx) - Enrutamiento.

## Contribución

1. Fork el repositorio.
2. Crea una rama para tu feature: `git checkout -b feature/nueva-funcionalidad`.
3. Realiza commits descriptivos.
4. Push y crea un Pull Request.

Sigue los patrones de arquitectura existentes para mantener consistencia.

## Licencia

Este proyecto está bajo una licencia genérica. Consulta los términos específicos si aplica.
