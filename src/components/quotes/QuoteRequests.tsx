import { useState } from "react";
import { Alert, Button, Paper, Stack, Typography } from "@mui/material";
import { PublicRequest, QuotesState } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { shortDate } from "../../utils/quotes/format";
import { TYPE_TEXT } from "../../utils/quotes/quote";
import { RequestInfo } from "./RequestInfo";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

export const QuoteRequests = ({ state, onQuote }: { state: QuotesState; onQuote: (id: string) => void }) => {
  const { run, notify } = useQuoteAction();
  const { data, reload } = useQuoteData(QuotesService.inbox);
  const [discarding, setDiscarding] = useState("");
  if (!data) return null;

  const discard = (r: PublicRequest) => run(async () => {
    await QuotesService.discardRequest(r.id);
    setDiscarding("");
    await reload();
    notify(`Solicitud ${r.number} descartada`);
  });

  return (
    <Stack spacing={2}>
      {!state.config.publicRequests && <Alert severity="info">El formulario público está cerrado. Un administrador lo abre en Parámetros.</Alert>}
      <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap" alignItems="center" justifyContent="space-between">
        <Typography color="text.secondary">Solicitudes que llegaron por el formulario público, de la más antigua a la más reciente.</Typography>
        <Button variant="outlined" onClick={() => run(async () => {
          await navigator.clipboard.writeText(`${window.location.origin}/solicitar-cotizacion/`);
          notify("Enlace copiado");
        })}>Copiar enlace para clientes</Button>
      </Stack>
      {!data.length && <Paper sx={{ p: 2 }}>No hay solicitudes pendientes.</Paper>}
      {data.map((r) => (
        <Paper key={r.id} sx={{ p: 2 }}>
          <Typography fontWeight={700}>{r.number} · {r.customer}</Typography>
          <Typography variant="body2" color="text.secondary">{shortDate(r.createdAt)} · {TYPE_TEXT[r.type]}{r.lines.length > 0 && ` · ${r.lines.length} producto(s) escritos`}</Typography>
          <RequestInfo request={r} />
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button variant="contained" onClick={() => onQuote(r.id)}>Cotizar</Button>
            {discarding === r.id
              ? <><Button color="error" variant="outlined" onClick={() => discard(r)}>Sí, descartar</Button><Button onClick={() => setDiscarding("")}>Cancelar</Button></>
              : <Button color="error" onClick={() => setDiscarding(r.id)}>Descartar</Button>}
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
};
