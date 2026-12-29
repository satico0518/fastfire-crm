import { Button, Stack, Typography } from "@mui/material";
import { PublicRequest } from "../../interfaces/Quote";
import { QuotesService } from "../../services/quotes.service";
import { download } from "../../utils/quotes/files";
import { useQuoteAction } from "./useQuoteAction";

/** Lo que escribió el cliente en el formulario público, con sus archivos. */
export const RequestInfo = ({ request: r }: { request: PublicRequest }) => {
  const { run } = useQuoteAction();
  return (
    <>
      <Typography variant="body2" color="text.secondary">{[r.taxId && `NIT ${r.taxId}`, r.contact, r.phone, r.email, r.city].filter(Boolean).join(" · ")}</Typography>
      {r.neededBy && <Typography variant="body2" color="warning.main">La necesita para el {r.neededBy.split("-").reverse().join("/")}</Typography>}
      {r.notes && <Typography variant="body2" sx={{ mt: 1, wordBreak: "break-word" }}>{r.notes}</Typography>}
      <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ mt: r.files.length ? 1 : 0 }}>
        {r.files.map((f, index) => (
          <Button key={index} size="small" onClick={() => run(async () => {
            const file = await QuotesService.requestFile(r.id, index);
            download(file.name, "application/octet-stream", file);
          })}>Descargar {f.name}</Button>
        ))}
      </Stack>
    </>
  );
};
