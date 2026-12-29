import { useCallback, useState } from "react";
import { Alert, Box, Button, IconButton, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { PublicRequest, QuoteRoute, QuotesState, QuoteType, ReadRequest, RequestLine } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { amountText, parseAmount } from "../../utils/quotes/format";
import { TYPE_TEXT } from "../../utils/quotes/quote";
import { RequestInfo } from "./RequestInfo";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

interface Row { key: number; description: string; quantity: string; unit: string; chapter: string }
interface Fields { customer: string; contact: string; email: string; phone: string; city: string; project: string; businessLine: string; type: string; route: string; requestedBy: string }

const EMPTY: Fields = { customer: "", contact: "", email: "", phone: "", city: "", project: "", businessLine: "PCI", type: "", route: "", requestedBy: "" };

const toRows = (lines: RequestLine[], first = 0): Row[] => lines.map((l, i) => ({ key: first + i, description: l.description, quantity: amountText(l.quantity), unit: l.unit, chapter: l.chapter ?? "" }));

interface Props { state: QuotesState; onCreated: (id: string) => void }

/** Cotiza una solicitud del formulario público, con los datos del cliente ya puestos. */
export const RequestQuoteForm = ({ id, ...props }: Props & { id: string }) => {
  const { data } = useQuoteData(useCallback(() => QuotesService.getRequest(id), [id]));
  return data && <QuoteForm {...props} from={data} />;
};

export const QuoteForm = ({ state, onCreated, from }: Props & { from?: PublicRequest }) => {
  const { run, notify } = useQuoteAction();
  const [text, setText] = useState("");
  const [fields, setFields] = useState<Fields>(from ? { ...EMPTY, customer: from.customer, contact: from.contact, email: from.email, phone: from.phone, city: from.city, type: from.type, route: "B" } : EMPTY);
  const [rows, setRows] = useState<Row[] | null>(from ? toRows(from.lines) : null);
  const [read, setRead] = useState<number[]>([]);
  const [doubts, setDoubts] = useState<string[]>([]);

  const show = (r: ReadRequest) => {
    if (from) {
      // Los datos del formulario mandan, y cada archivo suma sus ítems.
      setRows((all) => [...(all ?? []), ...toRows(r.lines, Math.max(-1, ...(all ?? []).map((x) => x.key)) + 1)]);
      setDoubts((all) => [...new Set([...all, ...r.doubts])]);
    } else {
      setFields({ ...fields, customer: r.customer, contact: r.contact ?? "", email: r.email ?? "", phone: r.phone ?? "" });
      setRows(toRows(r.lines));
      setDoubts(r.doubts);
    }
    notify(`${r.lines.length} ítem(s) leídos`);
  };
  const setRow = (key: number, change: Partial<Row>) => setRows((all) => all && all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const field = (name: keyof Fields) => ({
    size: "small" as const, value: fields[name], onChange: (e: { target: { value: string } }) => setFields({ ...fields, [name]: e.target.value }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const lines = (rows ?? [])
        .filter((r) => r.description.trim())
        .map((r) => ({ description: r.description.trim(), quantity: parseAmount(r.quantity) || 0, unit: r.unit.trim(), chapter: r.chapter.trim() }));
      const { requestedBy, type, route, ...customer } = fields;
      const { id } = await QuotesService.create({ ...customer, type: type as QuoteType, route: route as QuoteRoute, lines }, requestedBy, doubts, from?.id);
      onCreated(id);
    });
  };

  return (
    <Stack spacing={2}>
      {!state.products && <Alert severity="warning">El catálogo está vacío. Carga el listado de productos antes de cotizar.</Alert>}
      {from ? (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" gutterBottom>Solicitud {from.number}</Typography>
          <RequestInfo request={from} />
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
            {from.files.map((f, index) => {
              const sheet = /\.(xlsx|csv)$/i.test(f.name);
              return (sheet || state.ai) && (
                <Button key={index} variant="contained" disabled={read.includes(index)} onClick={() => run(async () => {
                  show(await QuotesService.readRequestFile(from.id, index));
                  setRead([...read, index]);
                })}>{sheet ? "Leer" : "Leer con IA"} {f.name}</Button>
              );
            })}
          </Stack>
        </Paper>
      ) : (
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" component="h2" gutterBottom>Solicitud del cliente</Typography>
        <TextField
          fullWidth multiline minRows={5} maxRows={14} value={text} onChange={(e) => setText(e.target.value)} label="Pega el correo o mensaje"
          helperText={state.ai ? undefined : 'Un ítem por línea, por ejemplo: 120 und sprinkler colgante 1/2". Para leer PDF, fotos y correos sin formato falta conectar la IA.'}
        />
        <Stack direction="row" spacing={1} sx={{ mt: 2 }} useFlexGap flexWrap="wrap">
          <Button variant="contained" onClick={() => run(async () => show(await QuotesService.readText(text)))}>Leer texto</Button>
          <Button component="label" variant="outlined" startIcon={<UploadFileIcon />}>
            {state.ai ? "Subir Excel, CSV, PDF o foto" : "Subir Excel o CSV"}
            <input
              hidden type="file" accept={state.ai ? ".xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp" : ".xlsx,.csv"}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(async () => show(await QuotesService.readFile(file)));
              }}
            />
          </Button>
        </Stack>
      </Paper>
      )}

      {rows && (
        <Stack component="form" spacing={2} onSubmit={submit}>
          {doubts.length > 0 && (
            <Alert severity="warning">
              Revisa estas dudas:
              <ul style={{ margin: 0, paddingLeft: 20 }}>{doubts.map((d) => <li key={d}>{d}</li>)}</ul>
            </Alert>
          )}
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" component="h2" gutterBottom>Cliente</Typography>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
              <TextField label="Nombre" required {...field("customer")} />
              <TextField label="Contacto" {...field("contact")} />
              <TextField label="Correo" type="email" {...field("email")} />
              <TextField label="Teléfono" {...field("phone")} />
              <TextField label="Ciudad" {...field("city")} />
              <TextField label="Proyecto o referencia" {...field("project")} />
              <TextField label="Tipo" select required {...field("type")}>
                {Object.entries(TYPE_TEXT).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
              </TextField>
              <TextField label="Ruta" select required {...field("route")}>
                <MenuItem value="A">A: cantidades validadas por Diseño</MenuItem>
                <MenuItem value="B">B: cuadro de cantidades del cliente</MenuItem>
              </TextField>
              <TextField label="Línea" {...field("businessLine")} />
              <TextField label="Solicita y aprueba" select required {...field("requestedBy")}>
                {state.users.map((u) => <MenuItem key={u.key} value={u.key}>{u.name}</MenuItem>)}
              </TextField>
            </Box>
          </Paper>
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" component="h2" gutterBottom>Ítems</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Capítulo es opcional: agrupa los ítems bajo un título con su subtotal, por ejemplo "Red contra incendios" o "Detección". Escribe el mismo en los ítems que van juntos.
            </Typography>
            <Stack spacing={1.5}>
              {rows.map((r) => (
                <Stack key={r.key} direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                  <TextField size="small" label="Descripción" sx={{ flex: "1 1 260px" }} value={r.description} onChange={(e) => setRow(r.key, { description: e.target.value })} />
                  <TextField size="small" label="Cantidad" sx={{ width: 110 }} value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} />
                  <TextField size="small" label="Unidad" sx={{ width: 100 }} value={r.unit} onChange={(e) => setRow(r.key, { unit: e.target.value })} />
                  <TextField size="small" label="Capítulo" sx={{ width: 180 }} value={r.chapter} onChange={(e) => setRow(r.key, { chapter: e.target.value })} />
                  <IconButton aria-label="Quitar ítem" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><DeleteOutlineIcon /></IconButton>
                </Stack>
              ))}
            </Stack>
            <Button sx={{ mt: 1 }} onClick={() => setRows([...rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, description: "", quantity: "", unit: "", chapter: rows.at(-1)?.chapter ?? "" }])}>Agregar ítem</Button>
          </Paper>
          <Box><Button type="submit" variant="contained">Buscar en el catálogo</Button></Box>
        </Stack>
      )}
    </Stack>
  );
};
