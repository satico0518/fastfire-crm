import { useState } from "react";
import { Box, createTheme, Tab, Tabs, ThemeProvider } from "@mui/material";
import { useSearchParams } from "react-router-dom";
import { MissingPrices } from "../../components/quotes/MissingPrices";
import { PriceRules } from "../../components/quotes/PriceRules";
import { QuoteCatalog } from "../../components/quotes/QuoteCatalog";
import { QuoteDetail } from "../../components/quotes/QuoteDetail";
import { QuoteFollowups } from "../../components/quotes/QuoteFollowups";
import { QuoteForm, RequestQuoteForm } from "../../components/quotes/QuoteForm";
import { QuoteRequests } from "../../components/quotes/QuoteRequests";
import { QuoteSettings } from "../../components/quotes/QuoteSettings";
import { QuotesList } from "../../components/quotes/QuotesList";
import { useQuoteData } from "../../components/quotes/useQuoteAction";
import { QuotesService } from "../../services/quotes.service";
import { useAuthStore } from "../../stores";
import { UnauthorizedPage } from "../unauthorized/UnauthorizedPage";

const theme = createTheme({
  palette: { mode: "dark", primary: { main: "#0a84ff" }, warning: { main: "#ff9f0a" }, background: { paper: "#1c1c1e" } },
  shape: { borderRadius: 10 },
  components: { MuiButton: { styleOverrides: { root: { textTransform: "none", fontWeight: 600 } } } },
});

const TABS = [
  ["lista", "Cotizaciones"], ["solicitudes", "Solicitudes"], ["nueva", "Nueva"], ["precios", "Precios por pedir"],
  ["seguimiento", "Seguimiento"], ["catalogo", "Catálogo"], ["parametros", "Parámetros"],
] as const;

export const QuotesPage = () => {
  const user = useAuthStore((state) => state.user);
  const allowed = user?.permissions?.includes("QUOTES") || user?.permissions?.includes("ADMIN");
  return allowed ? <ThemeProvider theme={theme}><Quotes /></ThemeProvider> : <UnauthorizedPage />;
};

const Quotes = () => {
  const [params, setParams] = useSearchParams();
  const { data: state, reload } = useQuoteData(QuotesService.getState);
  const id = params.get("id");
  const request = params.get("solicitud");
  const tab = TABS.find(([key]) => key === params.get("tab"))?.[0] ?? "lista";
  const inSettings = tab === "parametros" && !id;
  const [settingsOpened, setSettingsOpened] = useState(inSettings);
  if (inSettings && !settingsOpened) setSettingsOpened(true);
  const open = (quoteId: string) => setParams({ id: quoteId });

  return (
    <Box sx={{ width: "100%", color: "text.primary", bgcolor: "rgba(20, 20, 22, 0.88)", borderRadius: 2, p: { xs: 1, sm: 2 } }}>
      <Tabs value={tab} onChange={(_e, value: string) => setParams({ tab: value })} variant="scrollable" allowScrollButtonsMobile
        // La línea va como sombra: un borde le quita 1 px a la barra y MUI muestra las flechas aunque quepan todas.
        sx={{ boxShadow: (t) => `inset 0 -1px ${t.palette.divider}`, mb: 2 }}>
        {/* onClick: permite volver a la lista desde una cotización abierta */}
        {TABS.map(([key, label]) => <Tab key={key} value={key} label={label} sx={{ textTransform: "none" }} onClick={() => setParams({ tab: key })} />)}
      </Tabs>
      {state && <Box sx={{ mb: 1 }}><PriceRules config={state.config} isAdmin={state.user.isAdmin} onSettings={() => setParams({ tab: "parametros" })} /></Box>}
      {state && (
        id ? <QuoteDetail key={id} id={id} state={state} onBack={() => setParams({})} onOpen={open} />
          : tab === "solicitudes" ? <QuoteRequests state={state} onQuote={(solicitud) => setParams({ tab: "nueva", solicitud })} />
          : tab === "nueva" && request ? <RequestQuoteForm key={request} id={request} state={state} onCreated={open} />
          : tab === "nueva" ? <QuoteForm state={state} onCreated={open} />
          : tab === "precios" ? <MissingPrices onOpen={open} />
          : tab === "seguimiento" ? <QuoteFollowups onOpen={open} />
          : tab === "catalogo" ? <QuoteCatalog state={state} onChanged={reload} />
          : tab === "parametros" ? null
          : <QuotesList state={state} onOpen={open} />
      )}
      {/* Sigue montado al cambiar de pestaña, para no perder lo escrito sin guardar. */}
      {state && settingsOpened && <Box hidden={!inSettings}><QuoteSettings state={state} onChanged={reload} /></Box>}
    </Box>
  );
};
