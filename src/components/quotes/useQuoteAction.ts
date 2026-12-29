import { useCallback, useEffect, useState } from "react";
import { useUiStore } from "../../stores/ui/ui.store";

/** Ejecuta una acción con el indicador de carga del CRM y muestra el error si falla. */
export const useQuoteAction = () => {
  const setIsLoading = useUiStore((state) => state.setIsLoading);
  const setSnackbar = useUiStore((state) => state.setSnackbar);

  const notify = useCallback(
    (message: string, severity: "success" | "warning" | "error" = "success") =>
      setSnackbar({ open: true, message, severity, duration: severity === "success" ? 4000 : 8000 }),
    [setSnackbar]
  );

  const run = useCallback(
    async (action: () => Promise<unknown>): Promise<void> => {
      setIsLoading(true);
      try {
        await action();
      } catch (error) {
        notify(error instanceof Error ? error.message : "Algo falló. Intenta de nuevo", "error");
      } finally {
        setIsLoading(false);
      }
    },
    [notify, setIsLoading]
  );

  return { run, notify };
};

/** Carga datos al montar y permite volver a pedirlos. `load` debe ser estable. */
export const useQuoteData = <T,>(load: () => Promise<T>) => {
  const { run } = useQuoteAction();
  const [data, setData] = useState<T | null>(null);
  const reload = useCallback(async () => setData(await load()), [load]);
  useEffect(() => {
    void run(reload);
  }, [run, reload]);
  return { data, reload };
};
