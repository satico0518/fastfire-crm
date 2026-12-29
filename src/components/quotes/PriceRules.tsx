import { useState } from "react";
import { Box, Button, Popover, Typography } from "@mui/material";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { QuoteConfig } from "../../interfaces/Quote";

// Describe lo que hacen Store.loadCatalog, changeStatus e issues: si cambian, se actualiza aquí.
const RULES: [string, string][] = [
  ["Borradores", "Toman siempre el precio actual del catálogo."],
  ["Cotizaciones en aprobación, aprobadas o enviadas", "Conservan el precio con el que se pidió la aprobación. Si se devuelven para ajustes o se crea una versión corregida, toman el actual."],
  ["IVA", "Los precios del listado ya lo incluyen y no se suma otra vez. A los precios escritos a mano se les suma, salvo que marques “Ya incluye IVA”. En obra va sobre la utilidad."],
  ["Producto sin precio en el Excel", "Conserva el precio y la fecha que ya tenía."],
  ["Producto que ya no está en el Excel", "No se borra del catálogo."],
  ["Producto con otro nombre en el Excel", "Si no tiene código propio, entra como producto nuevo y el anterior también queda."],
  ["Precio cambiado en un solo producto", "Se reemplaza al subir el listado, si el Excel trae otro. Pásalo también al Excel."],
];

/** Se abre con un clic, y no al pasar el cursor, para que también sirva en el celular. */
export const PriceRules = ({ config, isAdmin, onSettings }: { config: QuoteConfig; isAdmin: boolean; onSettings: () => void }) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button size="small" startIcon={<InfoOutlinedIcon />} aria-haspopup="dialog" onClick={(e) => setAnchor(e.currentTarget)}>Cómo se actualizan los precios</Button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { role: "dialog", "aria-label": "Cómo se actualizan los precios", sx: { p: 2, boxSizing: "border-box", maxWidth: "min(460px, calc(100% - 32px))" } } }}>
        {[...RULES, ["Vencimiento", `Un precio vence a los ${config.maxPriceAgeDays} días de su fecha. Mientras esté vencido, no se puede pedir la aprobación.`]].map(([title, text]) => (
          <Box key={title} sx={{ mb: 1.5 }}>
            <Typography variant="subtitle2">{title}</Typography>
            <Typography variant="body2" color="text.secondary">{text}</Typography>
          </Box>
        ))}
        <Typography variant="body2">
          {isAdmin ? "El plazo de vencimiento se cambia en Parámetros." : "El plazo de vencimiento lo cambia un administrador en Parámetros."} Las demás reglas son fijas: para cambiarlas hay que ajustar el CRM.
        </Typography>
        <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 1 }}>
          {isAdmin && <Button size="small" onClick={() => { setAnchor(null); onSettings(); }}>Ir a Parámetros</Button>}
          <Button size="small" onClick={() => setAnchor(null)}>Cerrar</Button>
        </Box>
      </Popover>
    </>
  );
};
