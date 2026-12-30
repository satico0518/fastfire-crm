import { useCallback, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { QuotesState, QuoteStatus, QuoteView } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { buildEmail, quoteFileName } from "../../utils/quotes/email";
import { buildPdf, download, EXCEL_TYPE, imageData } from "../../utils/quotes/files";
import logo from "../../assets/img/Logo.jpg";
import { money, parseAmount, parsePercent, percentText, shortDate } from "../../utils/quotes/format";
import { approverText, canApprove, isDraft, MAX_NOTES, nextFor, STATUS_TEXT, TYPE_TEXT } from "../../utils/quotes/quote";
import { RequestInfo } from "./RequestInfo";
import { QuoteLineCard } from "./QuoteLineCard";
import { selectZero, trimZeros } from "./numberField";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

const ACTION: Record<QuoteStatus, string> = {
  por_aprobar: "Pedir aprobación", borrador: "Pedir ajustes", aprobada: "Aprobar", enviada: "Marcar como enviada", negociacion: "En negociación", ganada: "Ganada", perdida: "Perdida", descartada: "Eliminar borrador",
};
const ASK: Partial<Record<QuoteStatus, string>> = { borrador: "¿Qué se debe ajustar?", perdida: "¿Por qué se perdió?" };

interface Props { id: string; state: QuotesState; onBack: () => void; onOpen: (id: string) => void }

export const QuoteDetail = ({ id, state, onBack, onOpen }: Props) => {
  const { data: q, reload } = useQuoteData(useCallback(() => QuotesService.get(id), [id]));
  return (
    <Stack spacing={2}>
      <Button startIcon={<ArrowBackIcon />} onClick={onBack} sx={{ alignSelf: "flex-start" }}>Cotizaciones</Button>
      {q && <Detail key={q.id} q={q} state={state} reload={reload} onOpen={onOpen} onBack={onBack} />}
    </Stack>
  );
};

const Source = ({ id }: { id: string }) => {
  const { data } = useQuoteData(useCallback(() => QuotesService.getRequest(id), [id]));
  return data && (
    <Paper sx={{ p: 2 }}>
      <Typography variant="subtitle1">Solicitud {data.number}</Typography>
      <RequestInfo request={data} />
    </Paper>
  );
};

const Detail = ({ q, state, reload, onOpen, onBack }: Omit<Props, "id"> & { q: QuoteView; reload: () => Promise<void> }) => {
  const { run, notify } = useQuoteAction();
  const [asking, setAsking] = useState<QuoteStatus | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<"version" | "eliminar" | null>(null);
  const [terms, setTerms] = useState({ discount: percentText(q.discount), paymentTerms: q.paymentTerms ?? "", project: q.project ?? "", city: q.city ?? "", scope: q.scope ?? "", notes: q.notes ?? "", requestedBy: q.requestedBy.key });
  const [extra, setExtra] = useState({ description: "", quantity: "", unit: "", chapter: "" });

  const editable = q.status === "borrador";
  const open = q.lines.filter((l) => l.issues.length).length;
  const mayApprove = canApprove(q, state.user);
  // Aprobar sin guardar dejaría por fuera un compromiso con el cliente.
  const unsavedNotes = editable && terms.notes.trim() !== (q.notes ?? "");
  const blocked = (editable && (open > 0 || unsavedNotes || !q.config.confirmed)) || (q.status === "por_aprobar" && !mayApprove);

  const change = (status: QuoteStatus, reason?: string) => run(async () => {
    const { taskClosed } = await QuotesService.setStatus(q.id, status, reason);
    setAsking(null);
    setNote("");
    await reload();
    if (status === "por_aprobar") notify(`Lista. La debe aprobar ${approverText({ ...q, submittedBy: state.user })}`);
    else if (status === "enviada") notify(taskClosed ? "Enviada. La tarea del CRM quedó cerrada" : "Enviada. No encontré su tarea para cerrarla", taskClosed ? "success" : "warning");
    else notify(`Estado: ${STATUS_TEXT[status]}`);
  });

  const remove = () => run(async () => {
    setConfirming(null);
    const { request } = await QuotesService.setStatus(q.id, "descartada");
    onBack();
    notify(request ? `Borrador eliminado. La solicitud ${request} volvió a la pestaña Solicitudes` : "Borrador eliminado");
  });
  const newVersion = () => run(async () => {
    setConfirming(null);
    onOpen((await QuotesService.newVersion(q.id)).id);
  });
  const confirmation = {
    version: {
      title: "¿Crear una versión corregida?", action: "Crear versión", run: newVersion,
      text: `Sirve para cambiar una cotización que ya se aprobó. Se crea un borrador con los mismos ítems y los precios actuales del catálogo, y hay que aprobarlo otra vez. La ${q.number} no cambia.`,
    },
    eliminar: {
      title: "¿Eliminar este borrador?", action: "Eliminar borrador", run: remove,
      text: `No se puede deshacer. La ${q.number} sale de la lista y su número no se vuelve a usar: queda como eliminada en el control de consecutivos, con tu nombre y la fecha.${
        q.version > 1 ? " La cotización anterior no cambia." : q.source ? ` La solicitud ${q.source.number} vuelve a la pestaña Solicitudes.` : ""}`,
    },
  };

  const excel = async () => ({ name: `${quoteFileName(q)}.xlsx`, type: EXCEL_TYPE, ...(await QuotesService.excel(q.id)) });
  const pdf = async () => ({ name: `${quoteFileName(q)}.pdf`, type: "application/pdf", base64: buildPdf(q, await imageData(logo)) });

  const copyNotice = () => run(async () => {
    const link = `${window.location.origin}/cotizaciones?id=${q.id}`;
    await navigator.clipboard.writeText(`Cotización ${q.number} para ${q.customer}: ${money(q.totals.total)}, ${q.lines.length} ítems. ${canApprove(q, { ...q.requestedBy, isAdmin: false }) ? `${q.requestedBy.name}, por favor` : "Por favor"} revisar y aprobar: ${link}`);
    notify("Aviso copiado para WhatsApp");
  });

  return (
    <>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h5" component="h1">{q.number} · {q.customer}</Typography>
        <Typography color="text.secondary">{STATUS_TEXT[q.status]} · {TYPE_TEXT[q.type]} · Ruta {q.route} · {q.businessLine}</Typography>
        <Typography color="text.secondary">
          Solicitó: {q.requestedBy.name}{q.approvedBy && q.approvedAt ? ` · Aprobó: ${q.approvedBy}, ${shortDate(q.approvedAt)}` : ""}
        </Typography>
        <Typography sx={{ mt: 1 }}>
          Subtotal {money(q.totals.subtotal)}{q.totals.discount ? ` · Descuento ${money(q.totals.discount)}` : ""} · <strong>Total {money(q.totals.total)}</strong>
        </Typography>
        {q.notes && (
          <Alert severity="info" icon={false} sx={{ mt: 1 }}>
            <strong>Notas para el cliente</strong>
            <Typography variant="body2" sx={{ whiteSpace: "pre-line", wordBreak: "break-word" }}>{q.notes}</Typography>
          </Alert>
        )}
        {unsavedNotes && <Typography color="warning.main" sx={{ mt: 1 }}>Hay cambios sin guardar en las notas. Guárdalos en Condiciones.</Typography>}
        {q.reviewNote && <Alert severity="info" sx={{ mt: 1 }}>Ajustes pedidos por {q.reviewNote}</Alert>}
        {q.lostReason && <Alert severity="info" sx={{ mt: 1 }}>Motivo de pérdida: {q.lostReason}</Alert>}
        {editable && open > 0 && <Typography color="warning.main" sx={{ mt: 1 }}>{open} de {q.lines.length} ítems por resolver</Typography>}
        {editable && !q.config.confirmed && <Typography color="warning.main">Falta que un administrador confirme el AIU y el IVA en Parámetros.</Typography>}
        {q.status === "por_aprobar" && !mayApprove && (
          <Typography color="text.secondary" sx={{ mt: 1 }}>La debe aprobar {approverText(q)}.</Typography>
        )}
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 2 }}>
          {nextFor(q, state.user).filter((s) => s !== "descartada").map((s) => (
            <Button key={s} variant={["por_aprobar", "aprobada", "enviada"].includes(s) ? "contained" : "outlined"} disabled={blocked}
              onClick={() => (ASK[s] ? setAsking(s) : change(s))}>{ACTION[s]}</Button>
          ))}
          <Button variant="outlined" onClick={() => run(async () => { const f = await excel(); download(f.name, f.type, f); })}>Excel</Button>
          <Button variant="outlined" onClick={() => run(async () => { const f = await pdf(); download(f.name, f.type, f); })}>PDF</Button>
          {(q.status === "aprobada" || q.status === "enviada") && (
            <Button variant="outlined" onClick={() => run(async () => download(`${quoteFileName(q)}.eml`, "message/rfc822", buildEmail(q, [await excel(), await pdf()])))}>Preparar correo</Button>
          )}
          {q.status === "por_aprobar" && <Button variant="outlined" onClick={copyNotice}>Copiar aviso para WhatsApp</Button>}
          {!isDraft(q) && <Button variant="outlined" onClick={() => setConfirming("version")}>Crear versión corregida</Button>}
          {editable && <Button color="error" onClick={() => setConfirming("eliminar")}>{ACTION.descartada}</Button>}
        </Stack>
        {confirming && (
          <Dialog open onClose={() => setConfirming(null)} aria-labelledby="confirmar-titulo">
            <DialogTitle id="confirmar-titulo">{confirmation[confirming].title}</DialogTitle>
            <DialogContent><DialogContentText>{confirmation[confirming].text}</DialogContentText></DialogContent>
            <DialogActions>
              <Button onClick={() => setConfirming(null)}>Cancelar</Button>
              <Button variant="contained" color={confirming === "eliminar" ? "error" : "primary"} onClick={confirmation[confirming].run}>{confirmation[confirming].action}</Button>
            </DialogActions>
          </Dialog>
        )}
        {asking && (
          <Stack component="form" direction="row" spacing={1} sx={{ mt: 2 }} onSubmit={(e: React.FormEvent) => { e.preventDefault(); void change(asking, note); }}>
            <TextField size="small" fullWidth required autoFocus label={ASK[asking]} value={note} onChange={(e) => setNote(e.target.value)} />
            <Button type="submit" variant="contained">Guardar</Button>
          </Stack>
        )}
        {q.status === "aprobada" && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Envía el correo desde tu programa y luego márcala como enviada. Así se cierra la tarea.</Typography>}
      </Paper>

      {q.source && <Source id={q.source.id} />}
      {editable && q.doubts.length > 0 && (
        <Alert severity="warning">Dudas de la lectura:<ul style={{ margin: 0, paddingLeft: 20 }}>{q.doubts.map((d) => <li key={d}>{d}</li>)}</ul></Alert>
      )}
      {q.lines.map((l) => (
        // La clave cambia con el producto y sus alertas para que los campos muestren lo guardado.
        <QuoteLineCard key={`${l.id}-${l.item?.code}-${l.item?.price}-${l.quantity}-${l.unit}-${l.issues.length}-${l.chapter}`} quoteId={q.id} line={l} config={q.config} editable={editable} reload={reload} />
      ))}

      {editable && (
        <>
          <Paper sx={{ p: 2 }}>
            <Stack component="form" direction="row" spacing={1} useFlexGap flexWrap="wrap" onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              void run(async () => {
                await QuotesService.addLine(q.id, { ...extra, quantity: parseAmount(extra.quantity) || 0 });
                setExtra({ ...extra, description: "", quantity: "", unit: "" });
                await reload();
              });
            }}>
              <TextField size="small" required label="Agregar ítem" sx={{ flex: "1 1 260px" }} value={extra.description} onChange={(e) => setExtra({ ...extra, description: e.target.value })} />
              <TextField size="small" required label="Cantidad" sx={{ width: 110 }} value={extra.quantity} onChange={(e) => setExtra({ ...extra, quantity: e.target.value })} />
              <TextField size="small" label="Unidad" sx={{ width: 100 }} value={extra.unit} onChange={(e) => setExtra({ ...extra, unit: e.target.value })} />
              <TextField size="small" label="Capítulo" sx={{ width: 200 }} value={extra.chapter} onChange={(e) => setExtra({ ...extra, chapter: e.target.value })} />
              <Button type="submit" variant="outlined">Agregar</Button>
            </Stack>
          </Paper>
          <Paper sx={{ p: 2 }}>
            <Typography variant="subtitle1" gutterBottom>Condiciones</Typography>
            <Stack component="form" direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="flex-start" onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              void run(async () => {
                await QuotesService.setTerms(q.id, { ...terms, discount: terms.discount.trim() ? parsePercent(terms.discount) : 0 });
                await reload();
                notify("Condiciones guardadas");
              });
            }}>
              <TextField size="small" label="Proyecto o referencia" sx={{ flex: "1 1 320px" }} value={terms.project} onChange={(e) => setTerms({ ...terms, project: e.target.value })} />
              <TextField size="small" label="Ciudad" sx={{ width: 180 }} value={terms.city} onChange={(e) => setTerms({ ...terms, city: e.target.value })} />
              <TextField size="small" multiline maxRows={12} label="Presentación y alcance" sx={{ flex: "1 1 100%" }} value={terms.scope} onChange={(e) => setTerms({ ...terms, scope: e.target.value })} helperText="Va antes de la tabla. Vacío: usa el texto general de este tipo" />
              <TextField size="small" multiline maxRows={12} label="Notas" sx={{ flex: "1 1 100%" }} value={terms.notes} onChange={(e) => setTerms({ ...terms, notes: e.target.value })} slotProps={{ htmlInput: { maxLength: MAX_NOTES } }} helperText="Opcional. Acuerdos o compromisos solo de esta cotización. El cliente los ve en el PDF y el Excel, después de los totales" />
              <TextField size="small" label="Descuento (%)" sx={{ width: 160 }} value={terms.discount} onFocus={selectZero} onChange={(e) => setTerms({ ...terms, discount: trimZeros(e.target.value) })} helperText="Lo aprueba un administrador" />
              <TextField size="small" label="Forma de pago" sx={{ flex: "1 1 260px" }} value={terms.paymentTerms} onChange={(e) => setTerms({ ...terms, paymentTerms: e.target.value })} helperText="Vacía: usa la de este tipo" />
              <TextField size="small" select label="Solicita y aprueba" sx={{ width: 220 }} value={state.users.some((u) => u.key === terms.requestedBy) ? terms.requestedBy : ""} onChange={(e) => setTerms({ ...terms, requestedBy: e.target.value })}>
                {state.users.map((u) => <MenuItem key={u.key} value={u.key}>{u.name}</MenuItem>)}
              </TextField>
              <Button type="submit" variant="outlined">Guardar</Button>
            </Stack>
          </Paper>
        </>
      )}
      {q.followups.length > 0 && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1">Seguimiento</Typography>
          {q.followups.map((f) => <Typography key={f.at} variant="body2" color="text.secondary">{shortDate(f.at)}, {f.by}: {f.note}</Typography>)}
        </Paper>
      )}
    </>
  );
};
