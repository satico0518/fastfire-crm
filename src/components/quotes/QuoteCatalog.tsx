import { useState } from "react";
import { Alert, Button, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { CatalogItem, QuotesState } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { money } from "../../utils/quotes/format";
import { useQuoteAction } from "./useQuoteAction";

export const QuoteCatalog = ({ state, onChanged }: { state: QuotesState; onChanged: () => Promise<void> }) => {
  const { run } = useQuoteAction();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [result, setResult] = useState<{ loaded: number; warnings: string[] } | null>(null);
  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        <Typography gutterBottom>{state.products} producto(s) en el catálogo de cotizaciones. Es independiente del inventario.</Typography>
        <Button component="label" variant="contained" startIcon={<UploadFileIcon />}>
          Cargar o actualizar
          <input hidden type="file" accept=".xlsx,.csv" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void run(async () => { setResult(await QuotesService.importCatalog(file)); await onChanged(); });
          }} />
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Columnas: descripción y precio base (obligatorias), código, marca, descuento, IVA, total, unidad, fecha del precio, proveedor y sinónimos separados por punto y coma. Se cotiza el precio base menos el descuento.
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
                  <TableCell>{i.unit}</TableCell><TableCell>{money(i.price)}</TableCell><TableCell>{i.priceDate}</TableCell>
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
