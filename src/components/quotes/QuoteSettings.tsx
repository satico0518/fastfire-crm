import { useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { QuotesState, QuoteType } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { useUsersStore } from "../../stores/users/users.store";
import { useWorkgroupStore } from "../../stores/workgroups/workgroups.store";
import { parsePercent, percentText } from "../../utils/quotes/format";
import { TYPE_TEXT } from "../../utils/quotes/quote";
import { selectZero, trimZeros } from "./numberField";
import { useQuoteAction } from "./useQuoteAction";

type Props = { state: QuotesState; onChanged: () => Promise<void> };

/** Parte otra vez de lo guardado después de cada guardado. Entretanto conserva lo que se haya escrito. */
export const QuoteSettings = (props: Props) => {
  const [saves, setSaves] = useState(0);
  return <SettingsForm key={saves} {...props} onSaved={() => setSaves((n) => n + 1)} />;
};

const SettingsForm = ({ state, onChanged, onSaved }: Props & { onSaved: () => void }) => {
  const { run, notify } = useQuoteAction();
  const workgroups = useWorkgroupStore((s) => s.workgroups) ?? [];
  const users = (useUsersStore((s) => s.users) ?? []).filter((u) => u.isActive && !u.permissions?.includes("PROVIDER"));
  const c = state.config;
  const [f, setF] = useState({
    administracion: percentText(c.aiu.administracion), imprevistos: percentText(c.aiu.imprevistos), utilidad: percentText(c.aiu.utilidad), iva: percentText(c.iva),
    maxPriceAgeDays: String(c.maxPriceAgeDays), validityDays: String(c.validityDays), directorEmail: c.directorEmail,
    last: String(c.lastConsecutive), taskWorkgroupKey: c.taskWorkgroupKey, taskOwnerKey: c.taskOwnerKey, aiMonthlyLimit: String(c.aiMonthlyLimit),
  });
  const [texts, setTexts] = useState({ paymentTerms: c.paymentTerms, scope: c.scope, notes: c.notes });
  const [company, setCompany] = useState(c.company);
  const [type, setType] = useState<QuoteType>("obra");
  const [confirmed, setConfirmed] = useState(c.confirmed);
  const [publicRequests, setPublicRequests] = useState(c.publicRequests);
  const [publicSuggestions, setPublicSuggestions] = useState(c.publicSuggestions);
  const field = (name: keyof typeof f, label: string) => ({
    label, size: "small" as const, value: f[name], disabled: !state.user.isAdmin, onChange: (e: { target: { value: string } }) => setF({ ...f, [name]: e.target.value }),
  });
  const numberField = (name: keyof typeof f, label: string) => ({
    ...field(name, label), onFocus: selectZero, onChange: (e: { target: { value: string } }) => setF({ ...f, [name]: trimZeros(e.target.value) }),
  });
  const textField = (name: keyof typeof texts, label: string) => ({
    label, size: "small" as const, fullWidth: true, multiline: true, maxRows: 12, disabled: !state.user.isAdmin, value: texts[name][type],
    onChange: (e: { target: { value: string } }) => setTexts({ ...texts, [name]: { ...texts[name], [type]: e.target.value } }),
  });
  const companyField = (name: keyof typeof company, label: string) => ({
    label, size: "small" as const, disabled: !state.user.isAdmin, value: company[name], onChange: (e: { target: { value: string } }) => setCompany({ ...company, [name]: e.target.value }),
  });
  const now = JSON.stringify([f, texts, company, confirmed, publicRequests, publicSuggestions]);
  const [saved] = useState(now);
  const changed = now !== saved;
  const known = (keys: (string | undefined)[], value: string) => (keys.includes(value) ? value : "");

  return (
    <Stack component="form" spacing={2} onSubmit={(e: React.FormEvent) => {
      e.preventDefault();
      void run(async () => {
        await QuotesService.saveConfig({
          iva: parsePercent(f.iva), aiu: { administracion: parsePercent(f.administracion), imprevistos: parsePercent(f.imprevistos), utilidad: parsePercent(f.utilidad) },
          maxPriceAgeDays: Number(f.maxPriceAgeDays), validityDays: Number(f.validityDays), paymentTerms: texts.paymentTerms, scope: texts.scope, notes: texts.notes, company, margin: c.margin, directorEmail: f.directorEmail,
          lastConsecutive: Number(f.last), taskWorkgroupKey: f.taskWorkgroupKey, taskOwnerKey: f.taskOwnerKey, confirmed, publicRequests, publicSuggestions, aiMonthlyLimit: f.aiMonthlyLimit.trim() ? Number(f.aiMonthlyLimit) : NaN,
        });
        await onChanged();
        onSaved();
        notify("Parámetros guardados");
      });
    }}>
      {!state.user.isAdmin && <Alert severity="info">Solo un administrador puede cambiar los parámetros.</Alert>}
      <Paper sx={{ p: 2 }}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <TextField {...numberField("administracion", "Administración (%)")} />
          <TextField {...numberField("imprevistos", "Imprevistos (%)")} />
          <TextField {...numberField("utilidad", "Utilidad (%)")} />
          <TextField {...numberField("iva", "IVA (%)")} />
          <TextField {...numberField("maxPriceAgeDays", "Un precio vence a los (días)")} />
          <TextField {...numberField("validityDays", "Validez de la cotización (días)")} />
          <TextField {...numberField("last", "Último consecutivo usado")} />
          <TextField {...numberField("aiMonthlyLimit", "Tope de lecturas con IA al mes")}
            helperText={state.ai ? `${state.aiUsed} usadas este mes. Con 0 se apaga` : "La IA aún no está conectada"} />
          <TextField {...field("directorEmail", "Correo del Director Comercial")} type="email" sx={{ gridColumn: { sm: "span 2" } }} />
          <TextField {...field("taskWorkgroupKey", "Grupo de las tareas")} value={known(workgroups.map((w) => w.key), f.taskWorkgroupKey)} select helperText="Sin grupo no se crean tareas">
            <MenuItem value="">Ninguno</MenuItem>
            {workgroups.filter((w) => w.isActive).map((w) => <MenuItem key={w.key} value={w.key}>{w.name}</MenuItem>)}
          </TextField>
          <TextField {...field("taskOwnerKey", "Responsable de las tareas")} value={known(users.map((u) => u.key), f.taskOwnerKey)} select>
            <MenuItem value="">Sin asignar</MenuItem>
            {users.map((u) => <MenuItem key={u.key} value={u.key}>{u.firstName} {u.lastName}</MenuItem>)}
          </TextField>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>En obra o cantidades, el IVA se calcula sobre la utilidad. En los demás tipos, sobre los ítems cuyo precio no lo incluye. Los del listado de la empresa ya lo incluyen.</Typography>
        <FormControlLabel disabled={!state.user.isAdmin} control={<Checkbox checked={publicRequests} onChange={(e) => setPublicRequests(e.target.checked)} />}
          label="Recibir solicitudes por el formulario público." sx={{ display: "flex" }} />
        <FormControlLabel disabled={!state.user.isAdmin || !publicRequests} control={<Checkbox checked={publicSuggestions} onChange={(e) => setPublicSuggestions(e.target.checked)} />}
          label="Sugerir productos del catálogo en ese formulario mientras el cliente escribe. Cualquiera con el enlace podrá ver los nombres, nunca los precios." sx={{ display: "flex" }} />
        <FormControlLabel disabled={!state.user.isAdmin} control={<Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
          label="La empresa confirmó estos valores. Sin esto no se puede aprobar ninguna cotización." />
      </Paper>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" component="h2" gutterBottom>Textos de la cotización</Typography>
        <Stack spacing={2}>
          <TextField select size="small" label="Textos para" value={type} onChange={(e) => setType(e.target.value as QuoteType)} sx={{ maxWidth: 320 }}>
            {Object.entries(TYPE_TEXT).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
          </TextField>
          <TextField {...textField("scope", "Presentación y alcance, antes de la tabla")} />
          <TextField {...textField("paymentTerms", "Forma de pago")} />
          <TextField {...textField("notes", "Notas generales, una por línea")} />
        </Stack>
      </Paper>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" component="h2" gutterBottom>Datos de la empresa</Typography>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <TextField {...companyField("header", "Encabezado: razón social y NIT")} multiline />
          <TextField {...companyField("footer", "Pie de página: dirección y contacto")} multiline />
          <TextField {...companyField("bank", "Cuenta para consignar")} multiline />
          <TextField {...companyField("signer", "Quién firma")} />
          <TextField {...companyField("signerRole", "Cargo de quien firma")} />
        </Box>
      </Paper>
      {state.user.isAdmin && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Button type="submit" variant="contained" disabled={!changed}>Guardar</Button>
          {changed && <Typography variant="body2" color="warning.main">Hay cambios sin guardar</Typography>}
        </Box>
      )}
    </Stack>
  );
};
