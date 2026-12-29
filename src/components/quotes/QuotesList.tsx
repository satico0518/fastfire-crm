import { Alert, Box, Button, Link, Stack, Typography } from "@mui/material";
import { DataGrid, GridColDef } from "@mui/x-data-grid";
import { esES } from "@mui/x-data-grid/locales";
import { QuotesState, QuoteSummary } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { download, EXCEL_TYPE } from "../../utils/quotes/files";
import { money, shortDate } from "../../utils/quotes/format";
import { STATUS_TEXT } from "../../utils/quotes/quote";
import { useQuoteAction, useQuoteData } from "./useQuoteAction";

const columns: GridColDef<QuoteSummary>[] = [
  { field: "number", headerName: "Número", width: 160, valueGetter: (_v, q) => `${q.number} v${q.version}` },
  { field: "customer", headerName: "Cliente", flex: 1, minWidth: 180 },
  { field: "status", headerName: "Estado", width: 140, valueGetter: (_v, q) => STATUS_TEXT[q.status] },
  { field: "requestedBy", headerName: "Solicitó", width: 170, valueGetter: (_v, q) => q.requestedBy.name },
  { field: "createdAt", headerName: "Fecha", width: 130, valueFormatter: (v: number) => shortDate(v) },
  { field: "total", headerName: "Total", width: 150, align: "right", headerAlign: "right", valueFormatter: (v: number) => money(v) },
];

const averageHours = (list: QuoteSummary[]): number | null => {
  const sent = list.filter((q) => q.sentAt);
  return sent.length ? sent.reduce((t, q) => t + (q.sentAt! - q.createdAt), 0) / sent.length / 3_600_000 : null;
};

export const QuotesList = ({ state, onOpen }: { state: QuotesState; onOpen: (id: string) => void }) => {
  const { run } = useQuoteAction();
  const { data } = useQuoteData(QuotesService.list);
  const list = data ?? [];
  const waiting = list.filter((q) => q.status === "por_aprobar" && (state.user.isAdmin || q.requestedBy.key === state.user.key));
  const hours = averageHours(list);

  return (
    <Stack spacing={2}>
      {waiting.length > 0 && (
        <Alert severity="warning">
          Esperan tu aprobación:{" "}
          {waiting.map((q, i) => (
            <span key={q.id}>{i > 0 && ", "}<Link component="button" onClick={() => onOpen(q.id)}>{q.number} v{q.version} ({q.customer})</Link></span>
          ))}
        </Alert>
      )}
      <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap" alignItems="center" justifyContent="space-between">
        <Typography color="text.secondary">
          {hours === null ? "Aún no hay cotizaciones enviadas." : `Tiempo promedio hasta el envío: ${hours < 48 ? `${hours.toFixed(1)} horas` : `${(hours / 24).toFixed(1)} días`}`}
        </Typography>
        <Button onClick={() => run(async () => {
          const { base64, year } = await QuotesService.control();
          download(`Control de consecutivos ${year}.xlsx`, EXCEL_TYPE, { base64 });
        })}>Descargar control de consecutivos</Button>
      </Stack>
      <Box sx={{ width: "100%" }}>
        <DataGrid
          autoHeight rows={list} columns={columns} loading={!data} disableRowSelectionOnClick density="compact"
          onRowClick={(p) => onOpen(String(p.id))} sx={{ "& .MuiDataGrid-row": { cursor: "pointer" } }}
          initialState={{ pagination: { paginationModel: { pageSize: 25 } } }} pageSizeOptions={[25, 50, 100]}
          localeText={{ ...esES.components.MuiDataGrid.defaultProps.localeText, noRowsLabel: "Aún no hay cotizaciones" }}
        />
      </Box>
    </Stack>
  );
};
