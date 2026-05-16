import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const InputSchema = z.object({
  imageDataUrl: z
    .string()
    .min(50)
    .max(15_000_000)
    .refine((v) => v.startsWith("data:image/"), "Imagem inválida"),
});

export const TIERS = ["Sub 5", "LTN", "MTN", "HTN", "Chad", "True Adam"] as const;
export type Tier = (typeof TIERS)[number];

export const METRIC_KEYS = [
  "overall",
  "potencial",
  "aura",
  "jawline",
  "olhos",
  "cabelo",
  "pele",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type FaceAnalysis = {
  overall: number;
  potencial: number;
  aura: number;
  jawline: number;
  olhos: number;
  cabelo: number;
  pele: number;
  tier: Tier;
  tier_descricao: string;
  melhorias: Record<MetricKey, string[]>;
};

export type AnalyzeResponse =
  | { ok: true; data: FaceAnalysis }
  | { ok: false; error: string; code?: "missing_key" | "rate_limit" | "credits" | "invalid_image" | "unknown" };

const SYSTEM_PROMPT = `Você é um especialista em looksmaxing e análise estética facial masculina.
Analise a selfie frontal e responda APENAS com um objeto JSON válido (sem markdown, sem comentários) seguindo EXATAMENTE este schema, com notas inteiras de 0 a 100:

{
  "overall": number,
  "potencial": number,
  "aura": number,
  "jawline": number,
  "olhos": number,
  "cabelo": number,
  "pele": number,
  "tier": "Sub 5" | "LTN" | "MTN" | "HTN" | "Chad" | "True Adam",
  "tier_descricao": string,
  "melhorias": {
    "overall": string[],
    "potencial": string[],
    "aura": string[],
    "jawline": string[],
    "olhos": string[],
    "cabelo": string[],
    "pele": string[]
  }
}

Regras de tier (use overall como referência principal):
- Sub 5: 0–34 — abaixo da média, alto potencial de evolução.
- LTN (Low Tier Normie): 35–49 — comum, abaixo do meio.
- MTN (Mid Tier Normie): 50–62 — média, neutro.
- HTN (High Tier Normie): 63–77 — acima da média, presença boa.
- Chad: 78–91 — alta beleza masculina, presença forte.
- True Adam: 92–100 — top 0.1%, perfeição estética masculina.

Regras gerais:
- Cada lista de "melhorias" deve ter EXATAMENTE 3 dicas, MUITO CURTAS (2 a 4 palavras cada), em português, estilo looksmaxing direto.
  Exemplos: "reduzir bf", "mewing", "postura", "skincare", "hidratação", "iluminação frontal", "dormir melhor".
- "tier_descricao": 1 frase curta explicando o tier.
- "potencial" = nota estimada do teto estético atingível com looksmaxing.
- "aura" = presença, olhar, vibe, fotogenia.
- Se a imagem não for um rosto humano frontal: todas as notas = 0, tier "Sub 5", e melhorias.overall = ["envie selfie frontal"].
- NÃO inclua nada fora do objeto JSON.`;

export const analyzeFace = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => InputSchema.parse(input))
  .handler(async ({ data }): Promise<AnalyzeResponse> => {
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) {
      return {
        ok: false,
        code: "missing_key",
        error: "Configure sua chave de API para ativar a análise real.",
      };
    }

    try {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: "Analise esta selfie frontal e devolva o JSON conforme o schema." },
                { type: "image_url", image_url: { url: data.imageDataUrl } },
              ],
            },
          ],
          response_format: { type: "json_object" },
        }),
      });

      if (res.status === 429) {
        return { ok: false, code: "rate_limit", error: "Muitas requisições. Tente novamente em instantes." };
      }
      if (res.status === 402) {
        return { ok: false, code: "credits", error: "Créditos de IA esgotados na sua workspace." };
      }
      if (!res.ok) {
        const txt = await res.text();
        console.error("AI gateway error", res.status, txt);
        return { ok: false, code: "unknown", error: `Erro na análise (${res.status}).` };
      }

      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const raw = json.choices?.[0]?.message?.content ?? "";
      const cleaned = raw
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();

      let parsed: FaceAnalysis;
      try {
        parsed = JSON.parse(cleaned) as FaceAnalysis;
      } catch (e) {
        console.error("Failed to parse AI JSON", cleaned);
        return { ok: false, code: "unknown", error: "Não foi possível interpretar a resposta da IA." };
      }

      return { ok: true, data: parsed };
    } catch (e) {
      console.error("analyzeFace failed", e);
      return { ok: false, code: "unknown", error: "Falha inesperada ao chamar a IA." };
    }
  });
