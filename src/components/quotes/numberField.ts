import type { FocusEvent } from "react";

/** Quita los ceros que sobran a la izquierda: "09" es "9". Respeta "0", "0,5" y "0.5". */
export const trimZeros = (text: string): string => text.replace(/^0+(?=\d)/, "");

/** Al entrar a un campo que muestra 0, lo selecciona para que lo primero que se escriba lo reemplace. */
export const selectZero = (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
  if (e.target.value === "0") e.target.select();
};
