# Pattern catalogue: one task, one way

For every recurring task there is exactly one approved way here. An agent that meets a task from the table uses the specified way and example. If the way does not fit, or the task has no row, work stops and an ADR is created, not a second way.

A row is written when a way is decided: by `/capline:init` from the code the project already has, each confirmed by the user, and afterwards by an ADR.

## Data model

| Task | Way | Example | Decision |
|---|---|---|---|
| Entity with a generated key | Aspects `cuid, managed` | `db/schema.cds` (`Incidents`) | proposed |
| Entity keyed by an identifier from outside | `key ID : String` with `managed` | `db/schema.cds` (`Customers`) | proposed |
| Code list | `sap.common.CodeList` with `key code : String enum { ... }` and a CSV with the values | `db/schema.cds` (`Status`) | proposed |
| Default value | `default '<code>'` on the association in the model | `db/schema.cds` (`Incidents.urgency`) | proposed |
| Value derived from other fields, read only | Calculated element `name : String = <expression>` | `db/schema.cds` (`Customers.name`) | proposed |
| Format check of a field | `@assert.format` on the element in `db/` | `db/schema.cds` (`Customers.creditCardNo`) | proposed |

## Service and logic

| Task | Way | Example | Decision |
|---|---|---|---|
| Expose an entity | `entity <Name> as projection on my.<Name>;` in `srv/<name>-service.cds`, all elements | `srv/processor-service.cds` | proposed |
| Expose a referenced entity for value help without its own projection | `annotate my.<Entity> with @cds.autoexpose;` inside the service | `srv/processor-service.cds` | proposed |
| Custom logic of a service | Class `extends cds.ApplicationService` in `srv/<name>-service.js`, registration in `init()`, `return super.init()` | `srv/processor-service.js` | proposed |
| Set a value from input on save | `this.before(['CREATE','UPDATE'], <Entity>)` changing `req.data` | `srv/processor-service.js` (urgency) | proposed |
| Forbid a change depending on the stored state | `this.before('UPDATE', <Entity>)`, query `req.subject`, `req.reject` | `srv/processor-service.js` (closed incident) | proposed |

## UI

| Task | Way | Example | Decision |
|---|---|---|---|
| Annotate an application | One file `app/<app>/annotations.cds`, `annotate service.<Entity>`, included by `app/services.cds` | `app/incidents/annotations.cds` | proposed |
| Enable draft editing | `annotate service.<Entity> with @odata.draft.enabled;` in the application annotations | `app/incidents/annotations.cds` | proposed |
| List columns | `UI.LineItem` of `UI.DataField` with an i18n `Label` | `app/incidents/annotations.cds` (`Incidents`) | proposed |
| Filter fields | `UI.SelectionFields` on foreign keys | `app/incidents/annotations.cds` | proposed |
| Colour a status | `Criticality: <assoc>.criticality`, the number stored in the code list | `app/incidents/annotations.cds` | proposed |
| Object page sections | `UI.Facets` (`CollectionFacet`, `ReferenceFacet`) over `UI.FieldGroup` | `app/incidents/annotations.cds` | proposed |
| Table of child rows on the object page | `ReferenceFacet` targeting `<composition>/@UI.LineItem#<qualifier>` | `app/incidents/annotations.cds` (`conversation`) | proposed |
| Object page header | `UI.HeaderInfo` with `Title`, `Description`, `TypeImageUrl` | `app/incidents/annotations.cds` | proposed |
| Show a text instead of a code | `@Common.Text: <assoc>.descr` on the association, `code @Common.Text: descr` on the code list | `app/incidents/annotations.cds` (`status`) | proposed |
| Choose from a short code list | `@Common.ValueListWithFixedValues: true`; no hand-written `ValueList` | `app/incidents/annotations.cds` (`urgency`) | proposed |
| Value help for a business entity | Explicit `Common.ValueList` with `InOut` and `DisplayOnly` parameters, text arrangement `#TextOnly` | `app/incidents/annotations.cds` (`customer`) | proposed |
| Page layout and table settings | `sap.fe.templates` ListReport and ObjectPage targets, settings in `controlConfiguration` | `app/incidents/webapp/manifest.json` | proposed |
| Application texts of the manifest | `{{key}}` in `webapp/i18n/i18n.properties` | `app/incidents/webapp/manifest.json` | proposed |

## Tests

| Task | Way | Example | Decision |
|---|---|---|---|
| Authenticate a test request | `axios.defaults.auth = { username: 'alice' }` | `test/drafts.test.js` | proposed |
| Test a draft entity | `POST`, then `draftActivate` / `draftEdit`, keys with `IsActiveEntity` | `test/drafts.test.js` | proposed |
| Test with a remote system | `cds.test(<sample dir>, '--with-mocks')` and `cds.env.features.mocked_bindings = false` | `test/remote-service.test.js` | proposed |
| Test an opt-in capability | Copy the sample `.cds` into `srv/` in `beforeAll`, remove it in `afterAll` | `test/change-tracking.test.js` | proposed |
| UI journey | OPA5 with `sap/fe/test` page objects and `JourneyRunner` | `app/incidents/webapp/test/integration/opaTests.qunit.js` | proposed |

## Infrastructure

| Task | Way | Example | Decision |
|---|---|---|---|
| Roles of mock users for development | Set `cds.requires.auth.users.<user>.roles` in `server.js` under the `development` profile | `srv/server.js` | proposed |
| Offer an optional capability | A self-contained file or folder in `xmpls/` that is copied into the project, with a readme entry | `xmpls/readme.md` | proposed |
| Continuous integration | GitHub Actions: `npm i`, `npm test` on the supported Node versions | `.github/workflows/node.js.yml` | proposed |

## Open questions

The code solves these tasks in two ways. No row is written until the user picks one.

| Task | Way A | Way B |
|---|---|---|
| Give an element or entity its label | `@title` in the model, literal text (`db/schema.cds`, `Incidents.title`) | `@title` / `@Common.Label` with `{i18n>...}` in the application annotations (`app/incidents/annotations.cds`) |
| Model child rows owned by a parent | Anonymous composition of aspect, `Composition of many { ... }` (`db/schema.cds`, `Incidents.conversation`) | Named entity with a managed back association, `Composition of many Addresses on ...` (`db/schema.cds`, `Customers.addresses`) |
| Separator of initial data CSV | Comma (`db/data/sap.capire.incidents-Incidents.csv`) | Semicolon, used by the code lists (`db/data/sap.capire.incidents-Status.csv`) |
| Restrict a service | `@(requires: ...)` on the service definition (`srv/admin-service.cds`) | Separate `annotate <Service> with @(requires: ...)` file, opt-in (`xmpls/authorizations.cds`) |
| Serve the web application | CAP default serving of `app/`, `/incidents/webapp/` (`readme.md`) | Explicit `app.serve('/incidents/app')` (`cds-plugin.js`) |
| Start the server in a test | `cds.test(__dirname+'/..')` (`test/drafts.test.js`) | Set `cds.root`, then `cds.test()` without arguments (`test/attachments.test.js`) |
| Load the UI5 runtime | 1.148.12 from `ui5.sap.com` (`app/incidents/webapp/index.html`) | 1.120.0 from `sapui5.hana.ondemand.com` (`app/incidents/webapp/test/flpSandbox.html`) |

No row exists because the application has no instance of the task: localized error messages, logging, actions and functions, `@restrict`, UI extensions and fragments (`docs/registry/SERVICES.md`).

Remote service consumption and messaging exist only as samples whose model file calls itself "not in line with our best practices", so no row proposes them (`xmpls/remote-service/srv/mashup.cds`).
