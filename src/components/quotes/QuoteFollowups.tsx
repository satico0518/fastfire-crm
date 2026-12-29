import { useState } from "react";
import { Button, Link, Paper, Stack, TextField, Typography } from "@mui/material";
import { FollowupDue } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { money, shortDate } from "../../utils/quotes/format";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

const Followup = ({ q, onOpen, reload }: { q: FollowupDue; onOpen: (id: string) => void; reload: () => Promise<void> }) => {
  const { run, notify } = useQuoteAction();
  const [note, setNote] = useState("");
  return (
    <Paper sx={{ p: 2, ...(q.overdue && { borderLeft: "3px solid #ff9f0a" }) }}>
      <Typography><Link component="button" onClick={() => onOpen(q.id)}>{q.number} v{q.version}</Link> · {q.customer} · {money(q.total)}</Typography>
      <Typography variant="body2" color={q.overdue ? "warning.main" : "text.secondary"}>{q.overdue ? "Contactar ya, desde el" : "Próximo contacto:"} {shortDate(q.due)}</Typography>
      <Typography variant="body2" color="text.secondary">{[q.contact, q.phone, q.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}</Typography>
      {q.lastFollowup && <Typography variant="body2" color="text.secondary">Último: {shortDate(q.lastFollowup.at)}, {q.lastFollowup.by}: {q.lastFollowup.note}</Typography>}
      <Stack component="form" direction="row" spacing={1} sx={{ mt: 1 }} onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        void run(async () => {
          await QuotesService.addFollowup(q.id, note);
          setNote("");
          await reload();
          notify("Contacto registrado");
        });
      }}>
        <TextField size="small" required fullWidth label="Resultado del contacto" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" variant="contained">Registrar</Button>
      </Stack>
    </Paper>
  );
};

export const QuoteFollowups = ({ onOpen }: { onOpen: (id: string) => void }) => {
  const { data, reload } = useQuoteData(QuotesService.followups);
  if (!data) return null;
  return (
    <Stack spacing={2}>
      <Typography color="text.secondary">Primer contacto a las 24 horas del envío y después cada 2 días, hasta marcarla como ganada o perdida.</Typography>
      {!data.length && <Paper sx={{ p: 2 }}>No hay cotizaciones enviadas en seguimiento.</Paper>}
      {data.map((q) => <Followup key={q.id} q={q} onOpen={onOpen} reload={reload} />)}
    </Stack>
  );
};
