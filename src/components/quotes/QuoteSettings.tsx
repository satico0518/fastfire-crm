import { useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { QuotesState } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { useUsersStore } from "../../stores/users/users.store";
import { useWorkgroupStore } from "../../stores/workgroups/workgroups.store";
import { parsePercent, percentText } from "../../utils/quotes/format";
import { bogotaDate } from "../../utils/quotes/quote";
import { useQuoteAction } from "./useQuoteAction";

export const QuoteSettings = ({ state, onChanged }: { state: QuotesState; onChanged: () => Promise<void> }) => {
  const { run, notify } = useQuoteAction();
  const workgroups = useWorkgroupStore((s) => s.workgroups) ?? [];
  const users = (useUsersStore((s) => s.users) ?? []).filter((u) => u.isActive && !u.permissions?.includes("PROVIDER"));
  const c = state.config;
  const thisYear = Number(bogotaDate(Date.now()).slice(0, 4));
  const [f, setF] = useState({
    administracion: percentText(c.aiu.administracion), imprevistos: percentText(c.aiu.imprevistos), utilidad: percentText(c.aiu.utilidad), iva: percentText(c.iva),
    maxPriceAgeDays: String(c.maxPriceAgeDays), validityDays: String(c.validityDays), paymentTerms: c.paymentTerms, directorEmail: c.directorEmail,
    last: String(c.lastConsecutive.year === thisYear ? c.lastConsecutive.number : 0), taskWorkgroupKey: c.taskWorkgroupKey, taskOwnerKey: c.taskOwnerKey, aiMonthlyLimit: String(c.aiMonthlyLimit),
  });
  const [confirmed, setConfirmed] = useState(c.confirmed);
  const [publicRequests, setPublicRequests] = useState(c.publicRequests);
  const field = (name: keyof typeof f, label: string) => ({
    label, size: "small" as const, value: f[name], disabled: !state.user.isAdmin, onChange: (e: { target: { value: string } }) => setF({ ...f, [name]: e.target.value }),
  });
  const known = (keys: (string | undefined)[], value: string) => (keys.includes(value) ? value : "");

  return (
    <Stack component="form" spacing={2} onSubmit={(e: React.FormEvent) => {
      e.preventDefault();
      void run(async () => {
        await QuotesService.saveConfig({
          iva: parsePercent(f.iva), aiu: { administracion: parsePercent(f.administracion), imprevistos: parsePercent(f.imprevistos), utilidad: parsePercent(f.utilidad) },
          maxPriceAgeDays: Number(f.maxPriceAgeDays), validityDays: Number(f.validityDays), paymentTerms: f.paymentTerms, directorEmail: f.directorEmail,
          lastConsecutive: { year: thisYear, number: Number(f.last) }, taskWorkgroupKey: f.taskWorkgroupKey, taskOwnerKey: f.taskOwnerKey, confirmed, publicRequests, aiMonthlyLimit: f.aiMonthlyLimit.trim() ? Number(f.aiMonthlyLimit) : NaN,
        });
        await onChanged();
        notify("Parámetros guardados");
      });
    }}>
      {!state.user.isAdmin && <Alert severity="info">Solo un administrador puede cambiar los parámetros.</Alert>}
      <Paper sx={{ p: 2 }}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <TextField {...field("administracion", "Administración (%)")} />
          <TextField {...field("imprevistos", "Imprevistos (%)")} />
          <TextField {...field("utilidad", "Utilidad (%)")} />
          <TextField {...field("iva", "IVA (%)")} />
          <TextField {...field("maxPriceAgeDays", "Un precio vence a los (días)")} />
          <TextField {...field("validityDays", "Validez de la cotización (días)")} />
          <TextField {...field("last", "Último consecutivo usado este año")} />
          <TextField {...field("aiMonthlyLimit", "Tope de lecturas con IA al mes")}
            helperText={state.ai ? `${state.aiUsed} usadas este mes. Con 0 se apaga` : "La IA aún no está conectada"} />
          <TextField {...field("directorEmail", "Correo del Director Comercial")} type="email" />
          <TextField {...field("taskWorkgroupKey", "Grupo de las tareas")} value={known(workgroups.map((w) => w.key), f.taskWorkgroupKey)} select helperText="Sin grupo no se crean tareas">
            <MenuItem value="">Ninguno</MenuItem>
            {workgroups.filter((w) => w.isActive).map((w) => <MenuItem key={w.key} value={w.key}>{w.name}</MenuItem>)}
          </TextField>
          <TextField {...field("taskOwnerKey", "Responsable de las tareas")} value={known(users.map((u) => u.key), f.taskOwnerKey)} select>
            <MenuItem value="">Sin asignar</MenuItem>
            {users.map((u) => <MenuItem key={u.key} value={u.key}>{u.firstName} {u.lastName}</MenuItem>)}
          </TextField>
        </Box>
        <TextField {...field("paymentTerms", "Forma de pago general")} fullWidth sx={{ mt: 2 }} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>En obra, el IVA se calcula sobre la utilidad. En diseño y suministro, sobre el subtotal.</Typography>
        <FormControlLabel disabled={!state.user.isAdmin} control={<Checkbox checked={publicRequests} onChange={(e) => setPublicRequests(e.target.checked)} />}
          label="Recibir solicitudes por el formulario público." sx={{ display: "flex" }} />
        <FormControlLabel disabled={!state.user.isAdmin} control={<Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
          label="La empresa confirmó estos valores. Sin esto no se puede aprobar ninguna cotización." />
      </Paper>
      {state.user.isAdmin && <Box><Button type="submit" variant="contained">Guardar</Button></Box>}
    </Stack>
  );
};
