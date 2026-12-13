/**
 * Alfabetos sem caracteres ambíguos para geração de códigos curtos de sessão (`XXX-999`):
 * - Letras sem `I` e `O` (evita confusão com `1` e `0`).
 * - Dígitos sem `0` e `1` (evita confusão com `O` e `I`).
 */
export const PAIRING_LETTER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const PAIRING_DIGIT_ALPHABET = '23456789';

const STRICT_PAIRING_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{3}-[2-9]{3}$/;
const RELAXED_PAIRING_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{3}-[0-9]{3}$/;

export interface GeneratePairingCodeOptions {
  /**
   * Prefixo opcional de 3 letras (ex.: `'RBC'`). Se omitido, 3 letras aleatórias
   * do alfabeto não-ambíguo são geradas automaticamente.
   */
  readonly prefix?: string;
  /** Gerador pseudoaleatório injetável [0, 1) para testes determinísticos. */
  readonly random?: () => number;
}

export interface ValidatePairingCodeOptions {
  /**
   * Quando `true` (padrão), rejeita também os dígitos ambíguos `0` e `1` além das letras `O` e `I`.
   * Defina como `false` quando desejar aceitar códigos manuais compatíveis como `RBC-402`.
   */
  readonly strictUnambiguous?: boolean;
}

/**
 * Limpa e formata automaticamente uma entrada digitada pelo usuário para o padrão `XXX-999`.
 * Exemplos:
 * - `"rbc 428"` -> `"RBC-428"`
 * - `"rbc402"`  -> `"RBC-402"`
 * - `"  krt-739 "` -> `"KRT-739"`
 */
export function formatPairingCode(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  if (cleaned.length <= 3) {
    return cleaned;
  }

  return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
}

/**
 * Valida se um código curto de sessão segue o formato `XXX-999` sem caracteres ambíguos.
 * Aceita entrada com espaços ou minúsculas (normalizando via `formatPairingCode`).
 */
export function isValidPairingCode(
  raw: string,
  options: ValidatePairingCodeOptions = {},
): boolean {
  const { strictUnambiguous = true } = options;
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }

  // Rejeita entradas com mais de 6 caracteres alfanuméricos
  const rawAlnum = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (rawAlnum.length !== 6) {
    return false;
  }

  const formatted = formatPairingCode(trimmed);
  return strictUnambiguous
    ? STRICT_PAIRING_REGEX.test(formatted)
    : RELAXED_PAIRING_REGEX.test(formatted);
}

/**
 * Gera um código curto no formato `XXX-999` fácil de ditar e digitar no box,
 * garantindo ausência total de caracteres ambíguos (`0`, `1`, `O`, `I`).
 */
export function generatePairingCode(options: GeneratePairingCodeOptions = {}): string {
  const random = options.random ?? Math.random;

  let prefix: string;
  if (options.prefix !== undefined) {
    const cleanPrefix = options.prefix.trim().toUpperCase();
    if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ]{3}$/.test(cleanPrefix)) {
      throw new Error(
        `Invalid pairing prefix "${options.prefix}": must be 3 unambiguous letters (no O or I).`,
      );
    }
    prefix = cleanPrefix;
  } else {
    let generatedPrefix = '';
    for (let i = 0; i < 3; i++) {
      const idx = Math.floor(random() * PAIRING_LETTER_ALPHABET.length);
      generatedPrefix += PAIRING_LETTER_ALPHABET[Math.min(idx, PAIRING_LETTER_ALPHABET.length - 1)]!;
    }
    prefix = generatedPrefix;
  }

  let digits = '';
  for (let i = 0; i < 3; i++) {
    const idx = Math.floor(random() * PAIRING_DIGIT_ALPHABET.length);
    digits += PAIRING_DIGIT_ALPHABET[Math.min(idx, PAIRING_DIGIT_ALPHABET.length - 1)]!;
  }

  return `${prefix}-${digits}`;
}
