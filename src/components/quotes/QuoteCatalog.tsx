import { useState } from "react";
import { Alert, Button, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { CatalogItem, QuotesState } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { money } from "../../utils/quotes/format";
import { unitText } from "../../utils/quotes/pricing";
import { bogotaDate } from "../../utils/quotes/quote";
import { useQuoteAction } from "./useQuoteAction";

export const QuoteCatalog = ({ state, onChanged }: { state: QuotesState; onChanged: () => Promise<void> }) => {
  const { run } = useQuoteAction();
  const [query, setQuery] = useState("");
  const [date, setDate] = useState(() => bogotaDate(Date.now()));
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [result, setResult] = useState<{ loaded: number; warnings: string[] } | null>(null);
  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        <Typography gutterBottom>{state.products} producto(s) en el catálogo de cotizaciones. Es independiente del inventario.</Typography>
        <TextField type="date" size="small" label="Fecha de los precios" value={date} onChange={(e) => setDate(e.target.value)} InputLabelProps={{ shrink: true }}
          helperText="Hoy, si el listado está vigente. Desde ella se cuenta el vencimiento" sx={{ mr: 2, mb: 1 }} />
        <Button component="label" variant="contained" startIcon={<UploadFileIcon />}>
          Cargar o actualizar
          <input hidden type="file" accept=".xlsx,.csv" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void run(async () => { setResult(await QuotesService.importCatalog(file, date)); await onChanged(); });
          }} />
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Sirve el listado de precios de la empresa tal como está: se toman las hojas visibles con precio de venta y se avisa cuáles no se cargaron. Esos precios ya incluyen IVA. También un Excel o CSV sencillo con descripción y precio de venta sin IVA, y si quieres código, marca, unidad, fecha, proveedor y sinónimos.
        </Typography>
      </Paper>
      {result && (
        <Alert severity={result.warnings.length ? "warning" : "success"}>
          {result.loaded} producto(s) leídos{result.warnings.length > 0 && `, con ${result.warnings.length} aviso(s)`}
          <ul style={{ margin: 0, paddingLeft: 20, maxHeight: 260, overflowY: "auto" }}>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Alert>
      )}
      <Stack component="form" direction="row" spacing={1} onSubmit={(e: React.FormEvent) => { e.preventDefault(); void run(async () => setItems(await QuotesService.searchCatalog(query))); }}>
        <TextField size="small" fullWidth label="Buscar producto" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" variant="outlined">Buscar</Button>
      </Stack>
      {items && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead><TableRow>{["Código", "Descripción", "Marca", "Und", "Precio", "Fecha"].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>
              {items.map((i) => (
                <TableRow key={i.code}>
                  <TableCell>{i.code}</TableCell><TableCell>{i.description}</TableCell><TableCell>{i.brand}</TableCell>
                  <TableCell>{unitText(i.unit)}</TableCell><TableCell>{money(i.price)}{i.price !== null && (i.ivaIncluded ? " con IVA" : " sin IVA")}</TableCell><TableCell>{i.priceDate}</TableCell>
                </TableRow>
              ))}
              {!items.length && <TableRow><TableCell colSpan={6}>Sin resultados</TableCell></TableRow>}
            </TableBody>
          </Table>
          {items.length === 50 && <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>Se muestran los primeros 50.</Typography>}
        </TableContainer>
      )}
    </Stack>
  );
};
