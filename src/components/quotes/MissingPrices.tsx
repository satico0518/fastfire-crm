import { useState } from "react";
import { Button, Checkbox, Link, Paper, Stack, TextField, Typography } from "@mui/material";
import { QuotesService } from "../../services/quotes.service";
import { amountText } from "../../utils/quotes/format";
import { DAY } from "../../utils/quotes/quote";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

const waited = (at: number): string => {
  const days = Math.floor((Date.now() - at) / DAY);
  return days < 1 ? "hoy" : `hace ${days} día(s)`;
};

export const MissingPrices = ({ onOpen }: { onOpen: (id: string) => void }) => {
  const { run } = useQuoteAction();
  const { data, reload } = useQuoteData(QuotesService.missingPrices);
  const [chosen, setChosen] = useState<string[]>([]);
  const [supplier, setSupplier] = useState("");
  const [message, setMessage] = useState("");

  if (!data) return null;
  return (
    <Stack spacing={2}>
      <Typography color="text.secondary">Ítems de cotizaciones en borrador sin precio vigente. Elige varios y prepara un solo mensaje para el proveedor.</Typography>
      {!data.length && <Paper sx={{ p: 2 }}>No hay precios pendientes.</Paper>}
      {data.map((l) => (
        <Paper key={l.lineId} sx={{ p: 1, display: "flex", alignItems: "center", gap: 1 }}>
          <Checkbox checked={chosen.includes(l.lineId)} inputProps={{ "aria-label": `Elegir ${l.description}` }}
            onChange={(e) => setChosen(e.target.checked ? [...chosen, l.lineId] : chosen.filter((x) => x !== l.lineId))} />
          <div>
            <Typography>{l.item?.description ?? l.description}{!l.item && " (no está en el catálogo)"}</Typography>
            <Typography variant="body2" color="text.secondary">
              {amountText(l.quantity) || "?"} {l.unit} · <Link component="button" onClick={() => onOpen(l.quoteId)}>{l.number}</Link> · {l.requestedAt ? `Pedido a ${l.supplier}, ${waited(l.requestedAt)}` : "Sin pedir"}
            </Typography>
          </div>
        </Paper>
      ))}
      {data.length > 0 && (
        <Stack component="form" direction="row" spacing={1} useFlexGap flexWrap="wrap" onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          void run(async () => {
            setMessage((await QuotesService.requestPrices(supplier, chosen)).message);
            setChosen([]);
            await reload();
          });
        }}>
          <TextField size="small" required label="Proveedor" sx={{ flex: "1 1 240px" }} value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          <Button type="submit" variant="contained" disabled={!chosen.length}>Preparar mensaje</Button>
        </Stack>
      )}
      {message && <TextField multiline fullWidth label="Copia este mensaje y envíalo al proveedor" value={message} onFocus={(e) => e.target.select()} slotProps={{ input: { readOnly: true } }} />}
    </Stack>
  );
};
