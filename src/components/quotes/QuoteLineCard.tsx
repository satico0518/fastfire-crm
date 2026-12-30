import { useState } from "react";
import { Box, Button, Checkbox, Collapse, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { CatalogItem, QuoteConfig, QuoteLineView } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { amountText, money, parseAmount } from "../../utils/quotes/format";
import { saleFromCost, unitText } from "../../utils/quotes/pricing";
import { useQuoteAction } from "./useQuoteAction";

const positive = (text: string): number => {
  const n = parseAmount(text);
  if (!(n > 0)) throw new Error("Escribe un número mayor que 0");
  return n;
};

const label = (i: CatalogItem): string => [i.code, i.description, i.brand, money(i.price)].filter(Boolean).join(" · ");

interface Props { quoteId: string; line: QuoteLineView; config: QuoteConfig; editable: boolean; reload: () => Promise<void> }

/** 2026-06-01 -> 01/06/2026. El catálogo puede traer una fecha escrita de otra forma: se deja igual. */
const shownDate = (date: string) => date.replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3/$2/$1");

export const QuoteLineCard = ({ quoteId, line, config, editable, reload }: Props) => {
  const { run, notify } = useQuoteAction();
  const pending = line.issues.length > 0;
  const mustChoose = !line.item || line.issues.some((i) => i.code === "revisar");
  const expired = line.issues.some((i) => i.code === "precio_vencido");
  const [open, setOpen] = useState(pending);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CatalogItem[] | null>(null);
  const [code, setCode] = useState(mustChoose ? "" : line.item!.code);
  const [quantity, setQuantity] = useState(amountText(line.quantity));
  const [unit, setUnit] = useState(line.unit);
  const [chapter, setChapter] = useState(line.chapter ?? "");
  const [ivaIncluded, setIvaIncluded] = useState(line.item?.ivaIncluded === true);
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState(line.item?.price ? amountText(line.item.price) : "");
  const [product, setProduct] = useState({ description: line.description, unit: line.unit, code: "", price: "", supplier: "", ivaIncluded: false });

  const suggested = [...new Map([line.item, ...line.candidates].flatMap((i) => (i ? [[i.code, i] as const] : []))).values()];
  const options = found ?? suggested;
  const act = (action: () => Promise<string | void>) => (e?: React.FormEvent) => {
    e?.preventDefault();
    void run(async () => {
      const message = await action();
      await reload();
      if (message) notify(message);
    });
  };
  const row = { direction: "row", spacing: 1, useFlexGap: true, flexWrap: "wrap", component: "form", alignItems: "center" } as const;

  return (
    <Paper sx={{ p: 2, ...(pending && { borderLeft: "3px solid #ff9f0a" }) }}>
      <Typography fontWeight={700}>{line.description}</Typography>
      <Typography variant="body2" color="text.secondary">
        {amountText(line.quantity) || "0"} {unitText(line.unit)}
        {line.item && ` · ${line.item.code} ${line.item.description} · ${money(line.item.price)} por ${unitText(line.item.unit)}${line.item.price === null ? "" : line.item.ivaIncluded ? ", IVA incluido" : ", sin IVA"}`}
      </Typography>
      {line.issues.map((i) => <Typography key={i.code} variant="body2" color="warning.main">{i.text}</Typography>)}
      {line.differences.map((d) => <Typography key={d} variant="body2" color="text.secondary">{d}</Typography>)}
      {editable && (
        <>
          <Button size="small" sx={{ mt: 0.5 }} onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Ocultar" : pending ? "Resolver" : "Cambiar"}</Button>
          <Collapse in={open} unmountOnExit>
            <Stack spacing={1.5} sx={{ pt: 1 }}>
              <Stack {...row} onSubmit={act(async () => {
                if (!code) throw new Error("Elige un producto");
                const { learned } = await QuotesService.confirmItem(quoteId, line.id, code);
                return learned ? "Confirmado. La próxima vez lo reconocerá solo" : "Confirmado solo para esta cotización, porque los datos técnicos difieren";
              })}>
                <TextField select size="small" label="Producto" sx={{ flex: "1 1 280px", minWidth: 0 }} value={options.some((i) => i.code === code) ? code : ""} onChange={(e) => setCode(e.target.value)}
                  helperText={!options.length ? "Sin sugerencias: búscalo o créalo" : mustChoose && !code ? `${options.length} ${found ? "resultado(s)" : "parecido(s)"} para elegir` : undefined}>
                  {options.map((i) => <MenuItem key={i.code} value={i.code} sx={{ whiteSpace: "normal" }}>{label(i)}</MenuItem>)}
                </TextField>
                <Button type="submit" variant="contained">Confirmar</Button>
              </Stack>
              <Stack {...row} onSubmit={(e: React.FormEvent) => {
                e.preventDefault();
                void run(async () => {
                  const r = await QuotesService.searchCatalog(query);
                  if (!r.length) throw new Error("No hay productos con esas palabras");
                  setFound(r);
                  setCode("");
                  notify(`${r.length} resultado(s) en la lista de productos`);
                });
              }}>
                <TextField size="small" label="Buscar otro en el catálogo" sx={{ flex: "1 1 280px" }} value={query} onChange={(e) => setQuery(e.target.value)} />
                <Button type="submit" variant="outlined">Buscar</Button>
              </Stack>
              <Stack {...row} onSubmit={act(async () => { await QuotesService.setQuantity(quoteId, line.id, positive(quantity), unit, chapter); })}>
                <TextField size="small" label="Cantidad" sx={{ width: 120 }} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                <TextField size="small" label="Unidad" sx={{ width: 110 }} value={unit} onChange={(e) => setUnit(e.target.value)} />
                <TextField size="small" label="Capítulo" sx={{ width: 200 }} value={chapter} onChange={(e) => setChapter(e.target.value)} />
                <Button type="submit" variant="outlined">Guardar</Button>
              </Stack>
              {line.item ? (
                <Stack {...row} onSubmit={act(async () => { await QuotesService.setPrice(line.item!.code, positive(price), ivaIncluded); return "Precio guardado en el catálogo con fecha de hoy"; })}>
                  {config.margin > 0 && (
                    <TextField size="small" label="Costo del proveedor, sin IVA" sx={{ width: 240 }} value={cost} onChange={(e) => {
                      setCost(e.target.value);
                      const n = parseAmount(e.target.value);
                      if (n > 0) {
                        setPrice(amountText(saleFromCost(n, config)));
                        setIvaIncluded(true); // la fórmula del listado ya suma el IVA
                      }
                    }} helperText="Calcula la venta como en el listado" />
                  )}
                  <TextField size="small" label="Precio de venta de hoy" sx={{ width: 280 }} value={price} onChange={(e) => setPrice(e.target.value)}
                    {...(expired && { color: "warning" as const, focused: true, FormHelperTextProps: { sx: { color: "warning.main", fontWeight: 600 } } })}
                    helperText={expired ? `${line.item.priceDate ? `Precio vencido: es del ${shownDate(line.item.priceDate)}` : "Precio sin fecha"}. Escribe el de hoy y guárdalo`
                      : line.item.priceDate ? `El actual es del ${shownDate(line.item.priceDate)}` : undefined} />
                  <FormControlLabel control={<Checkbox size="small" checked={ivaIncluded} onChange={(e) => setIvaIncluded(e.target.checked)} />} label="Ya incluye IVA" />
                  <Button type="submit" variant="outlined">Guardar precio</Button>
                </Stack>
              ) : (
                <Box>
                  <Typography variant="subtitle2" gutterBottom>O créalo como producto nuevo</Typography>
                  <Stack {...row} onSubmit={act(async () => {
                    await QuotesService.createProduct(quoteId, line.id, { ...product, price: product.price.trim() ? positive(product.price) : undefined });
                    return "Producto creado en el catálogo";
                  })}>
                    <TextField size="small" required label="Descripción" sx={{ flex: "1 1 260px" }} value={product.description} onChange={(e) => setProduct({ ...product, description: e.target.value })} />
                    <TextField size="small" required label="Unidad" sx={{ width: 100 }} value={product.unit} onChange={(e) => setProduct({ ...product, unit: e.target.value })} />
                    <TextField size="small" label="Código (opcional)" sx={{ width: 160 }} value={product.code} onChange={(e) => setProduct({ ...product, code: e.target.value })} />
                    <TextField size="small" label="Precio de venta (si lo tienes)" sx={{ width: 230 }} value={product.price} onChange={(e) => setProduct({ ...product, price: e.target.value })} />
                    <FormControlLabel control={<Checkbox size="small" checked={product.ivaIncluded} onChange={(e) => setProduct({ ...product, ivaIncluded: e.target.checked })} />} label="Ya incluye IVA" />
                    <TextField size="small" label="Proveedor" sx={{ width: 180 }} value={product.supplier} onChange={(e) => setProduct({ ...product, supplier: e.target.value })} />
                    <Button type="submit" variant="outlined">Crear producto</Button>
                  </Stack>
                </Box>
              )}
              <Box><Button size="small" color="error" onClick={() => act(async () => { await QuotesService.removeLine(quoteId, line.id); })()}>Quitar ítem</Button></Box>
            </Stack>
          </Collapse>
        </>
      )}
    </Paper>
  );
};
