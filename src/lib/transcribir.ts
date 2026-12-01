import "server-only";
import { createGateway, experimental_transcribe as transcribe } from "ai";

// Transcribe una grabación de voz (español de México) con el AI Gateway de Vercel,
// el mismo que usa el importador de estados de cuenta.
export const MODELO_TRANSCRIPCION = () => process.env.TRANSCRIPCION_MODELO || "openai/gpt-4o-mini-transcribe";

const CONTEXTO = "Gastos y pagos personales en México: cuentas de banco (Banorte, BBVA, Scotiabank, Banamex), "
  + "tarjetas de crédito, cargos, abonos, depósitos, importes en pesos, proveedores y conceptos.";

export async function transcribirAudio(audio: Uint8Array): Promise<string> {
  const { text } = await transcribe({
    model: createGateway().transcriptionModel(MODELO_TRANSCRIPCION()),
    audio,
    providerOptions: { openai: { language: "es", prompt: CONTEXTO } },
    maxRetries: 1,
  });
  return text.replace(/\s+/g, " ").trim();
}
