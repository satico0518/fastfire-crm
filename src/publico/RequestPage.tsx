import { useEffect, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Checkbox, Container, createTheme, CssBaseline, FormControlLabel, IconButton, Link, MenuItem, Paper, Stack, TextField, ThemeProvider, Typography,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import Logo from "../assets/img/Logo.jpg";
import { INTAKE, INTAKE_FILES } from "../utils/quotes/intake";
import { parseAmount } from "../utils/quotes/format";

const theme = createTheme({
  palette: { primary: { main: "#a93226" }, background: { default: "#f4f5f7" } },
  shape: { borderRadius: 10 },
  components: { MuiButton: { styleOverrides: { root: { textTransform: "none", fontWeight: 600 } } } },
});

const TYPES = [["suministro", "Suministro de equipos o materiales"], ["obra", "Obra o instalación"], ["diseno", "Diseño"], ["mantenimiento", "Mantenimiento"]];
const EMPTY = { customer: "", taxId: "", contact: "", email: "", phone: "", city: "", type: "", neededBy: "", notes: "", website: "" };
interface Suggestion { name: string; unit: string }
interface Row { key: number; description: string; quantity: string; unit: string }

const EMPTY_ROW: Row = { key: 0, description: "", quantity: "", unit: "" };

/** Producto con sugerencias del catálogo. El cliente puede dejar lo que escribió aunque no esté en la lista. */
const ProductField = ({ row, suggest, onChange }: { row: Row; suggest: boolean; onChange: (change: Partial<Row>) => void }) => {
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (!suggest || typed.trim().length < 3) { setOptions([]); return; }
    const stop = new AbortController();
    // Espera una pausa al escribir. Si falla, el campo sigue sirviendo como texto libre.
    const wait = setTimeout(() => {
      fetch(`/api/quote-products?q=${encodeURIComponent(typed.trim())}`, { signal: stop.signal })
        .then((r) => (r.ok ? r.json() : { products: [] })).then((r) => setOptions(r.products ?? [])).catch(() => undefined);
    }, 250);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [suggest, typed]);

  return (
    <Autocomplete freeSolo disableClearable size="small" sx={{ flex: "1 1 240px" }}
      options={options} filterOptions={(all) => all} getOptionLabel={(o) => (typeof o === "string" ? o : o.name)}
      inputValue={row.description}
      onInputChange={(_e, value, reason) => {
        if (reason === "input") { onChange({ description: value }); setTyped(value); }
      }}
      onChange={(_e, value) => {
        if (typeof value === "string") return;
        onChange({ description: value.name, unit: value.unit });
        setTyped("");
        document.getElementById(`cantidad-${row.key}`)?.focus();
      }}
      // Enter elige la sugerencia; no debe enviar la solicitud a medias.
      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
      renderInput={(params) => <TextField {...params} label="Producto" />}
    />
  );
};

const toBase64 = (file: File) => new Promise<{ name: string; base64: string }>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(",")[1] ?? "" });
  reader.onerror = () => reject(new Error(`No pudimos abrir "${file.name}"`));
  reader.readAsDataURL(file);
});

const newId = () => crypto.randomUUID();
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export const RequestPage = () => {
  const [id, setId] = useState(newId);
  const [f, setF] = useState(EMPTY);
  const [rows, setRows] = useState<Row[]>([EMPTY_ROW]);
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [number, setNumber] = useState("");
  const [open, setOpen] = useState(true);
  const [suggest, setSuggest] = useState(false);

  useEffect(() => {
    fetch("/api/quote-request").then((r) => r.json()).then((r) => { setOpen(r.open !== false); setSuggest(r.suggest === true); }).catch(() => undefined);
  }, []);

  const field = (name: keyof typeof EMPTY, label: string, maxLength: number) => ({
    label, value: f[name], size: "small" as const, fullWidth: true, slotProps: { htmlInput: { maxLength } },
    onChange: (e: { target: { value: string } }) => setF({ ...f, [name]: e.target.value }),
  });
  const setRow = (key: number, change: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const addFiles = (added: File[]) => {
    const all = [...files, ...added];
    if (all.length > INTAKE.maxFiles) return setError(`Adjunta máximo ${INTAKE.maxFiles} archivos`);
    if (all.reduce((n, x) => n + x.size, 0) > INTAKE.maxBytes) return setError("Los archivos superan 4 MB en total. Si son planos pesados, cuéntanos en los comentarios y te decimos cómo enviarlos");
    setError("");
    setFiles(all);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files.length && !f.notes.trim() && !rows.some((r) => r.description.trim())) {
      return setError("Escribe los productos, adjunta un archivo o describe lo que necesitas");
    }
    setSending(true);
    setError("");
    try {
      const body = {
        ...f, id, consent, files: await Promise.all(files.map(toBase64)),
        lines: rows.map((r) => ({ description: r.description, quantity: parseAmount(r.quantity) || 0, unit: r.unit })),
      };
      const r = await fetch("/api/quote-request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const answer = await r.json().catch(() => null);
      if (r.status === 429) throw new Error("Enviaste varias solicitudes seguidas. Espera un minuto e intenta de nuevo");
      if (!r.ok || !answer?.number) throw new Error(answer?.error ?? "No pudimos recibir la solicitud. Intenta de nuevo");
      setNumber(answer.number);
    } catch (x) {
      setError(x instanceof TypeError ? "No hay conexión. Tus datos siguen aquí: intenta de nuevo" : (x as Error).message);
    } finally {
      setSending(false);
    }
  };

  const again = () => {
    setId(newId());
    setNumber("");
    setRows([EMPTY_ROW]);
    setFiles([]);
    setF({ ...f, type: "", neededBy: "", notes: "" });
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Container maxWidth="md" sx={{ py: { xs: 2, sm: 4 } }}>
        <Box component="img" src={Logo} alt="Fast Fire de Colombia" sx={{ height: 56, mb: 2 }} />
        {number ? (
          <Paper sx={{ p: 3 }} role="status">
            <Typography variant="h5" component="h1" gutterBottom>Recibimos tu solicitud</Typography>
            <Typography>Tu número de radicado es <strong>{number}</strong>. Guárdalo para preguntar por tu cotización. Te responderemos a {f.email}.</Typography>
            <Button sx={{ mt: 2 }} variant="outlined" onClick={again}>Enviar otra solicitud</Button>
          </Paper>
        ) : !open ? (
          <Alert severity="info">Por ahora no estamos recibiendo solicitudes por este medio. Escríbenos por correo.</Alert>
        ) : (
          <Stack component="form" spacing={2} onSubmit={submit}>
            <Box>
              <Typography variant="h5" component="h1">Solicitar cotización</Typography>
              <Typography color="text.secondary">Cuéntanos qué necesitas. Al enviar recibirás un número de radicado.</Typography>
            </Box>
            <Paper sx={{ p: 2 }}>
              <Typography variant="h6" component="h2" gutterBottom>Tus datos</Typography>
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                <TextField {...field("customer", "Empresa o cliente", 150)} required autoComplete="organization" />
                <TextField {...field("taxId", "NIT o cédula (opcional)", 30)} />
                <TextField {...field("contact", "Nombre de contacto", 100)} required autoComplete="name" />
                <TextField {...field("email", "Correo", 120)} required type="email" autoComplete="email" />
                <TextField {...field("phone", "Teléfono o WhatsApp", 40)} required type="tel" autoComplete="tel" />
                <TextField {...field("city", "Ciudad del proyecto", 80)} required />
              </Box>
            </Paper>
            <Paper sx={{ p: 2 }}>
              <Typography variant="h6" component="h2" gutterBottom>Qué necesitas</Typography>
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                <TextField {...field("type", "Tipo de trabajo", 20)} select required>
                  {TYPES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                </TextField>
                <TextField {...field("neededBy", "Para cuándo la necesitas (opcional)", 10)} type="date" slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today() } }} />
              </Box>
              <Typography variant="subtitle1" sx={{ mt: 2 }}>Productos</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{suggest ? "Escribe y elige de la lista. Si no aparece, deja lo que escribiste: igual lo cotizamos." : "Si son pocos, escríbelos aquí en lugar de adjuntar un archivo."}</Typography>
              <Stack spacing={1.5}>
                {rows.map((r) => (
                  <Stack key={r.key} direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                    <ProductField row={r} suggest={suggest} onChange={(change) => setRow(r.key, change)} />
                    <TextField id={`cantidad-${r.key}`} size="small" label="Cantidad" sx={{ width: 110 }} value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} />
                    <TextField size="small" label="Unidad" sx={{ width: 100 }} value={r.unit} onChange={(e) => setRow(r.key, { unit: e.target.value })} />
                    <IconButton aria-label="Quitar producto" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><DeleteOutlineIcon /></IconButton>
                  </Stack>
                ))}
              </Stack>
              {rows.length < INTAKE.maxLines && (
                <Button onClick={() => setRows([...rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, description: "", quantity: "", unit: "" }])}>Agregar producto</Button>
              )}
              <Typography variant="subtitle1" sx={{ mt: 2 }}>Archivos</Typography>
              <Typography variant="body2" color="text.secondary">
                Si son muchos productos, llena <Link href="/plantilla-solicitud.xlsx" download>esta plantilla de Excel</Link> y adjúntala. También puedes adjuntar tu propio cuadro de cantidades, un PDF o fotos. Máximo {INTAKE.maxFiles} archivos y 4 MB en total.
              </Typography>
              {files.map((x, i) => (
                <Stack key={`${x.name}-${i}`} direction="row" alignItems="center">
                  <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{x.name}</Typography>
                  <IconButton size="small" aria-label={`Quitar ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Stack>
              ))}
              <Button component="label" variant="outlined" startIcon={<UploadFileIcon />} sx={{ mt: 1 }}>
                Adjuntar archivo
                <input hidden type="file" multiple accept={INTAKE_FILES} onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
              </Button>
              <TextField {...field("notes", "Comentarios (opcional)", 2000)} multiline minRows={3} sx={{ mt: 2 }} />
            </Paper>
            {/* Trampa para programas de spam: las personas no la ven ni llegan a ella con el teclado. */}
            <Box aria-hidden sx={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }}>
              <input name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
            </Box>
            <FormControlLabel
              control={<Checkbox required checked={consent} onChange={(e) => setConsent(e.target.checked)} />}
              label="Autorizo a Fast Fire de Colombia a usar estos datos para preparar esta cotización y hacerle seguimiento."
            />
            {error && <Alert severity="error">{error}</Alert>}
            <Box><Button type="submit" variant="contained" size="large" disabled={sending}>{sending ? "Enviando..." : "Enviar solicitud"}</Button></Box>
          </Stack>
        )}
      </Container>
    </ThemeProvider>
  );
};
