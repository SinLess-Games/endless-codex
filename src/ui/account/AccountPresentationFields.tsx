import { useId } from "react";
import {
  accountPreferencesSchema,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";

const choices = [
  [
    "displayLanguage",
    "Display language",
    "Idioma de pantalla",
    [
      ["en", "English", "Inglés"],
      ["es", "Spanish", "Español"],
    ],
  ],
  [
    "regionalFormat",
    "Date and number format",
    "Formato de fecha y número",
    [
      ["en-US", "English (US)", "Inglés (EE. UU.)"],
      ["en-GB", "English (UK)", "Inglés (Reino Unido)"],
      ["es-ES", "Spanish (Spain)", "Español (España)"],
      ["es-MX", "Spanish (Mexico)", "Español (México)"],
    ],
  ],
  [
    "themePreset",
    "Account theme",
    "Tema de la cuenta",
    [
      ["device", "Device default", "Predeterminado del dispositivo"],
      ["celestial-dark", "Celestial Dark", "Celestial oscuro"],
      ["celestial-light", "Celestial Light", "Celestial claro"],
      ["abyss-oled", "Abyss OLED", "Abismo OLED"],
      ["royal-gold", "Royal Gold", "Oro real"],
    ],
  ],
  [
    "readingWidth",
    "Reading width",
    "Ancho de lectura",
    [
      ["standard", "Standard", "Estándar"],
      ["narrow", "Narrow", "Estrecho"],
      ["wide", "Wide", "Amplio"],
    ],
  ],
  [
    "readingSpacing",
    "Reading spacing",
    "Espaciado de lectura",
    [
      ["standard", "Standard", "Estándar"],
      ["relaxed", "Relaxed", "Holgado"],
    ],
  ],
  [
    "readingFont",
    "Reading font",
    "Fuente de lectura",
    [
      ["theme", "Use theme font", "Usar fuente del tema"],
      ["system", "System", "Sistema"],
      ["serif", "Serif", "Con serifas"],
      ["mono", "Monospace", "Monoespaciada"],
    ],
  ],
  [
    "readingDirection",
    "Reading direction",
    "Dirección de lectura",
    [
      ["auto", "Automatic", "Automática"],
      ["ltr", "Left to right", "De izquierda a derecha"],
      ["rtl", "Right to left", "De derecha a izquierda"],
    ],
  ],
] as const;

export function AccountPresentationFields({
  value,
  onChange,
  basic = false,
}: {
  value: AccountPreferences;
  onChange: (patch: Partial<AccountPreferences>) => void;
  basic?: boolean;
}) {
  const fieldId = useId();
  const spanish = value.displayLanguage === "es";
  return (
    <fieldset className="grid gap-3" lang={spanish ? "es" : "en"}>
      <legend className="font-heading">
        {spanish ? "Lectura e idioma" : "Reading and language"}
      </legend>
      {!basic && (
        <p>
          {spanish
            ? "El español está disponible en estos ajustes y en partes del lector. Otras pantallas pueden seguir en inglés."
            : "Spanish is available in these settings and parts of the reader. Other screens may remain in English."}
        </p>
      )}
      {choices.map(([key, english, es, options]) => {
        if (basic && key !== "readingWidth" && key !== "readingSpacing") return null;
        return (
          <div key={key}>
            <label htmlFor={fieldId + key}>{spanish ? es : english}</label>
            <select
              id={fieldId + key}
              className="block w-full rounded border p-2"
              value={value[key]}
              onChange={(event) => {
                const next = accountPreferencesSchema.shape[key].safeParse(event.target.value);
                if (next.success) onChange({ [key]: next.data });
              }}
            >
              {options.map(([id, en, translated]) => (
                <option key={id} value={id}>
                  {spanish ? translated : en}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      <label className="flex gap-2">
        <input
          type="checkbox"
          checked={value.preferCaptions}
          onChange={(event) => onChange({ preferCaptions: event.target.checked })}
        />
        {spanish ? "Preferir subtítulos y transcripciones" : "Prefer captions and transcripts"}
      </label>
      <small>
        {spanish
          ? "Se aplica cuando hay subtítulos o un reproductor compatible."
          : "Applies when captions or a supported player are available."}
      </small>
    </fieldset>
  );
}
