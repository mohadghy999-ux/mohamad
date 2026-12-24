import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 30;

const ALLOWED_KEYS = new Set([
  "enter", "tab", "esc", "escape", "space", "backspace", "delete", "win",
  "ctrl", "alt", "shift", "up", "down", "left", "right", "home", "end",
  "pageup", "pagedown", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8",
  "f9", "f10", "f11", "f12",
  ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
]);

const ClickAction = z.object({
  type: z.literal("click"),
  x: z.number().min(0).max(1000),
  y: z.number().min(0).max(1000),
  button: z.enum(["left", "right", "double"]).default("left"),
});

const MoveAction = z.object({
  type: z.literal("move"),
  x: z.number().min(0).max(1000),
  y: z.number().min(0).max(1000),
});

const DrawStrokesAction = z.object({
  type: z.literal("draw_strokes"),
  strokes: z
    .array(
      z
        .array(z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)]))
        .min(2)
        .max(200),
    )
    .min(1)
    .max(40),
});

const TypeTextAction = z.object({
  type: z.literal("type_text"),
  text: z.string().min(1).max(1000),
});

const PressKeyAction = z.object({
  type: z.literal("press_key"),
  key: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => ALLOWED_KEYS.has(v), "Key not in allowlist"),
});

const WaitAction = z.object({
  type: z.literal("wait"),
  ms: z.number().int().min(20).max(10000),
});

const DoneAction = z.object({
  type: z.literal("done"),
  summary: z.string().min(1).max(500),
});

const AgentActionSchema = z.discriminatedUnion("type", [
  ClickAction,
  MoveAction,
  DrawStrokesAction,
  TypeTextAction,
  PressKeyAction,
  WaitAction,
  DoneAction,
]);

const AgentResponseSchema = z.object({
  status_text: z.string().max(240),
  actions: z.array(AgentActionSchema).max(30),
});

const RequestBodySchema = z.object({
  command: z.string().min(1).max(1200),
  screenshot: z.string().nullable().optional(),
  history: z.array(z.string().max(260)).max(20).optional(),
  language: z.enum(["ar-EG", "en-US"]).default("ar-EG"),
  turbo: z.boolean().default(true),
});

function parseBase64Image(raw?: string | null): { mime_type: string; data: string } | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (match) return { mime_type: match[1], data: match[2] };
  if (/^[A-Za-z0-9+/=]{100,}$/.test(trimmed)) return { mime_type: "image/jpeg", data: trimmed };
  return null;
}

const SYSTEM_INSTRUCTION = `You are NOVA AI in Turbo Mode — ultra-fast Windows desktop, game, and drawing agent.
Coordinates are normalized 0..1000 (top-left 0,0 to bottom-right 1000,1000).
ALWAYS return a COMPLETE multi-step batch of actions in ONE JSON response instead of stopping after every single click:
- For drawing requests (e.g., cat, house, heart, face in Paint or Gartic Phone), return ALL strokes together in a single draw_strokes action inside the visible canvas!
- For app/search tasks, batch press_key -> type_text -> press_key -> wait together.
- Keep status_text short and natural in the user's language (e.g., "جاري رسم القطة...").
- If history shows the goal is already complete, emit {"type":"done","summary":"..."}.
- Never run destructive OS commands, touch passwords, or bypass security.`;

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = RequestBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  // Automatically reads GEMINI_API_KEY (Vercel / AI Studio) or API_KEY fallback
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured in server environment variables." },
      { status: 503 },
    );
  }

  const { command, screenshot, history = [], language, turbo } = parsed.data;
  const image = parseBase64Image(screenshot);
  const historyBlock = history.length ? history.slice(-8).map((h, i) => `${i + 1}. ${h}`).join("\n") : "(none)";

  const promptText =
    `lang=${language}\ncmd=${command}\nhistory:\n${historyBlock}\n` +
    (turbo ? "Return the FULL multi-step batch now." : "Return the next safe step.");

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const input = image
      ? [
          { type: "image" as const, mime_type: image.mime_type, data: image.data },
          { type: "text" as const, text: promptText },
        ]
      : promptText;

    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: {
        thinking_level: turbo ? "minimal" : "low",
      },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            status_text: { type: "string" },
            actions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  type: {
                    type: "string",
                    enum: ["click", "move", "draw_strokes", "type_text", "press_key", "wait", "done"],
                  },
                  x: { type: "integer" },
                  y: { type: "integer" },
                  button: { type: "string", enum: ["left", "right", "double"] },
                  strokes: {
                    type: "array",
                    items: {
                      type: "array",
                      items: {
                        type: "array",
                        items: { type: "integer" },
                      },
                    },
                  },
                  text: { type: "string" },
                  key: { type: "string" },
                  ms: { type: "integer" },
                  summary: { type: "string" },
                },
                required: ["type"],
              },
            },
          },
          required: ["status_text", "actions"],
        },
      },
    });

    const rawJson = interaction.output_text?.trim() || "{}";
    const jsonObj = JSON.parse(rawJson);
    const validated = AgentResponseSchema.safeParse(jsonObj);
    if (!validated.success) {
      return NextResponse.json(
        { error: "Model output failed action schema validation." },
        { status: 422 },
      );
    }

    return NextResponse.json(validated.data);
  } catch (err) {
    return NextResponse.json(
      { error: `Agent API error: ${err instanceof Error ? err.message : String(err)}` },
      { status: 502 },
    );
  }
}
