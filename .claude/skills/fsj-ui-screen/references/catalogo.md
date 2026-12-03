# Shared Primitives Catalog

Real exports from `shared/ui`, `shared/format`, `shared/labels`, `shared/validation`, `shared/time`, and `shared/errors`. One line per primitive; read the target file for full prop signatures before use.

## `shared/ui/`

- `shared/ui/action-error.ts`: `actionError`, `actionErrorMessage`, `ActionErrorState` — normalize unknown errors into UI action error state.
- `shared/ui/action-menu.tsx`: `ActionMenu` (`ActionMenuProps`, `ActionMenuItem`) — row/header dropdown action menu.
- `shared/ui/avatar.tsx`: `Avatar` — initials avatar from `name`.
- `shared/ui/brand-header.tsx`: `BrandHeader` — pharmacy brand header block.
- `shared/ui/buscador-navegable.tsx`: `BuscadorNavegable` (`SugerenciaNavegable`, `BuscadorNavegableProps`) — navigable search combobox for list filtering.
- `shared/ui/cantidad.tsx`: `Cantidad` — renders a `CantidadFormateada` value.
- `shared/ui/co-firma-dt.tsx`: `CoFirmaDt` (`CoFirmaDtProps`, `CoFirmaDtOpcion`) — Director Técnico co-signature selector/fields.
- `shared/ui/codigo-lector-input.tsx`: `CodigoLectorInput`, `soportaEnmascaradoCss` — masked barcode/QR reader input.
- `shared/ui/combobox.tsx`: `Combobox`, `filtrarOpciones` (`ComboboxOption`, `ComboboxActionOption`, `ComboboxProps`) — searchable select/combobox with optional `enterRunsAction`.
- `shared/ui/date-input.tsx`: `DateInput` (`DateInputProps`) — masked date or month (`precision`) input with calendar popover.
- `shared/ui/date-input-calendar.tsx`: `CalendarBody` (`View`) — calendar grid used by `DateInput`.
- `shared/ui/date-input.utils.ts`: `MONTHS`, `MIN_YEAR`, `MAX_YEAR`, `computePosition`, `parts`, `toIso`, `daysInMonth`, `isValidIso`, `addDays`, `addMonths`, `weekdayIndex`, `isInRange`, `clampIso`, `monthWeeks`, `formatDisplay`, `longLabel`, `maskTyping`, `parseDisplay` — date input helpers.
- `shared/ui/date-range-field.tsx`: `DateRangeField` (`DateRangeFieldProps`) — `desde`/`hasta` date range inputs.
- `shared/ui/detached-form.tsx`: `DetachedForm` (`DetachedFormProps`) — form element rendered outside a table/card and linked via `form={id}`.
- `shared/ui/empty-state.tsx`: `EmptyState` (`EmptyStateProps`) — empty list/section placeholder with optional action.
- `shared/ui/enfocar-al-agregar.ts`: `agregarYEnfocar`, `filaDeLista` — focus first input of newly appended `data-fila` row.
- `shared/ui/field-errors.ts`: `useFieldErrors`, `markInvalidFields`, `clearInvalidFields`, `FIELD_ERROR_EVENT` (`FieldErrorEventDetail`) — highlight invalid fields on action error.
- `shared/ui/fila-desplegable.tsx`: `FilaDesplegable`, `idDetalleFila` (`FilaDesplegableProps`) — expandable table row with detail panel.
- `shared/ui/filter-drawer.tsx`: `FilterDrawer`, `FilterPopover` (`FilterDrawerProps`, `FilterPopoverProps`) — collapsible/popover filter containers with active count badge.
- `shared/ui/filter-form.tsx`: `FilterForm` (`FilterFormProps`) — GET filter form wrapper.
- `shared/ui/filter-multi-select.tsx`: `FilterMultiSelect` (`FilterMultiSelectOption`, `FilterMultiSelectProps`) — multi-select filter control.
- `shared/ui/filtro-opciones.tsx`: `FiltroOpciones` (`FiltroOpcionesProps`) — URL-param option filter using `Combobox`.
- `shared/ui/form-parts.tsx`: `SubmitButton`, `FormActions`, `FormMessage`, `FormFeedback`, `buttonClassName`, `formClassName`, `errorFieldsOf` (`FormActionState`, `SuccessState`, `FormLayout`, `ButtonVariant`, `SubmitButtonProps`, `FormMessageProps`, `FormFeedbackProps`) — standard form buttons, layout classes, and feedback banners.
- `shared/ui/href-con-param.ts`: `hrefConParam` — build URL with updated query parameter.
- `shared/ui/info-hint.tsx`: `InfoHint` — accessible popover info tooltip.
- `shared/ui/link-pending.tsx`: `LinkPending` — inline pending indicator for `Link` navigation (`useLinkStatus`).
- `shared/ui/motivo-form.tsx`: `MotivoField`, `CollapsibleActionCard`, `MotivoForm` (`CollapsibleActionCardProps`, `MotivoFormProps`) — collapsible confirmation form requiring a `motivo` reason.
- `shared/ui/numero-input.tsx`: `NumeroInput` (`NumeroInputProps`) — decimal/numeric input normalizing locale separators.
- `shared/ui/operador.tsx`: `OperadorContextProvider`, `useOperador` (`CamposDeOperador`, `OperadorContextValue`) — sector-account operator PIN context.
- `shared/ui/page-header.tsx`: `PageHeader` (`Breadcrumb`, `PageHeaderProps`) — page title, description, breadcrumbs, and actions.
- `shared/ui/pagination.tsx`: `Pagination` (`PaginationProps`) — URL-based pagination bar.
- `shared/ui/password-input.tsx`: `PasswordInput` — password input with visibility toggle.
- `shared/ui/recordar-sinonimo-switch.tsx`: `RecordarSinonimoSwitch` — toggle to remember a droga synonym mapping.
- `shared/ui/route-dialog.tsx`: `RouteDialog`, `useRouteDialogClose` (`RouteDialogProps`) — intercepting-route modal dialog wrapper.
- `shared/ui/search-field.tsx`: `SearchField` (`SearchFieldProps`) — labeled search input for filter forms.
- `shared/ui/simple-form.tsx`: `SimpleForm` (`SimpleFormProps`, re-exports `ButtonVariant`, `FormActionState`, `FormLayout`) — standard form wired with `useFormSubmit`, `useFieldErrors`, and `FormFeedback`.
- `shared/ui/sinonimo-hint.tsx`: `SinonimoHint`, `NombrePrincipalHint` — subtle synonym/canonical name hint badges.
- `shared/ui/status-badge.tsx`: `StatusBadge`, `ToneBadge`, `estadoTone` (`BadgeTone`) — status/tone pill badges.
- `shared/ui/status-summary.tsx`: `StatusSummary` (`StatusSummaryItem`, `StatusSummaryProps`) — summary bar of status counts.
- `shared/ui/summary-list.tsx`: `SummaryList` (`SummaryBreakdown`, `SummaryListItem`, `SummaryListProps`) — key/value summary list with optional breakdown.
- `shared/ui/tab-nav.tsx`: `TabNav` (`TabNavItem`, `TabNavProps`) — accessible tab navigation bar.
- `shared/ui/toast.tsx`: `toast`, `ToastOnMount`, `Toaster` — lightweight toast notifications.
- `shared/ui/use-form-submit.ts`: `useFormSubmit` (`FormSubmit`, `FormSubmitOptions`) — wraps `useActionState` so React 19 keeps user input on error.
- `shared/ui/waves-background.tsx`: `WavesBackground` — decorative auth/landing wave background.

## `shared/format/`

- `shared/format/cantidad.ts`: `crearCatalogoUnidades`, `formatNumero`, `formatCantidadExacta`, `equivalenciaGramosMg`, `cantidadesFichaTecnica`, `formatStockEntero`, `formatCantidad`, `formatCantidadesFila`, `unidadesPracticas`, `equivalenciasPracticas`, `CADENAS_CONVERTIBLES`, `UNIDADES_PRACTICAS` (`UnidadFormato`, `UnidadOrigen`, `ModoCantidad`, `CantidadFormateada`, `CatalogoUnidades`, `CantidadesFichaTecnica`, `EquivalenciaPractica`, `EquivalenciasPracticas`) — unit conversion and quantity formatting.
- `shared/format/fecha.ts`: `formatFecha`, `formatFechaIso`, `formatVencimientoLote`, `formatFechaHora` — date and timestamp formatting.
- `shared/format/monto.ts`: `formatearMonto`, `formatearCostoUnitario` — ARS currency and unit cost formatting.
- `shared/format/potencia.ts`: `relacionConcentracion`, `valorPotencia`, `formatPotencia`, `relacionConcentracionIngresada` — drug potency formatting.
- `shared/format/texto-filtro.ts`: `textoDeFiltro` — normalize filter search string.
- `shared/format/usuario.ts`: `nombreDeUsuario`, `ETIQUETA_ADMINISTRADOR` (`UsuarioNombrable`) — display user name or admin label.

## `shared/labels/`

- `shared/labels/enum-labels.ts`: `FORMA_FARMACEUTICA_LABELS`, `MODO_EXPRESION_LABELS`, `ESTADO_RECETA_LABELS`, `ESTADO_PREPARACION_LABELS`, `ESTADO_USUARIO_LABELS`, `ORIGEN_RECETA_LABELS`, `TIPO_LIBRO_LABELS`, `TIPO_MOVIMIENTO_LABELS`, `ORIGEN_PARTIDA_LABELS`, `TIPO_MOVIMIENTO_CONTRALOR_LABELS`, `ETIQUETA_SIN_PROVEEDOR`, `ETIQUETA_ELABORADO_EN_FARMACIA`, `etiquetaSinProveedor`, `etiquetaDe` — Spanish labels for Prisma enums.
- `shared/labels/field-labels.ts`: `FIELD_LABELS`, `fieldLabel`, `formatIssuePath` — Spanish field labels and zod issue path formatter.

## `shared/validation/`

- `shared/validation/index.ts`: `nonEmptyString`, `esFechaIso`, `fechaIso`, `fechaVencimientoLote`, `filtroFechaIso`, `textoOpcional`, `uuid`, `email`, `decimalString`, `positiveDecimalString`, `nonNegativeDecimalString` — shared zod schemas and date helpers.
- `shared/validation/dni.ts`: `normalizarDni`, `dniValido`, `MENSAJE_DNI_INVALIDO` — Argentine DNI normalization and validation.
- `shared/validation/digito-verificador.ts`: `digitoVerificadorAfipValido` — AFIP CUIT/CUIL check-digit validator.

## `shared/time/`

- `shared/time/jornada.ts`: `jornadaDe`, `inicioDeJornada`, `rangoDeJornadas` — business-day (`jornada`) timezone calculations.
- `shared/time/vencimiento-lote.ts`: `finDeMes`, `fechaFinDeMes` — month-end expiration date helpers.

## `shared/errors/`

- `shared/errors/index.ts`: `AppError`, `DomainError`, `AuthenticationError`, `AuthorizationError`, `StepUpRequiredError`, `OperadorRequeridoError`, `PasosPendientesError`, `NotFoundError`, `ValidationError`, `ConflictError`, `InvariantViolationError`, `mapDbError`, `userMessageFor`, `logErrorForDiagnostics`, `toSafeError` (`AppErrorCode`, `AppErrorOptions`, `SafeError`) — typed error hierarchy and DB/safe error mappers.
- `shared/errors/mensajes-invariantes.ts`: `MENSAJES_INVARIANTES`, `MENSAJE_INVARIANTE_GENERICO`, `mensajeGlobalParaInvariante`, `mensajeParaInvariante` — user-facing Spanish messages for DB invariant codes.
