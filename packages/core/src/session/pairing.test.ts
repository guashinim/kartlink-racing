import { describe, expect, it } from 'vitest';
import {
  PAIRING_DIGIT_ALPHABET,
  PAIRING_LETTER_ALPHABET,
  formatPairingCode,
  generatePairingCode,
  isValidPairingCode,
} from './pairing';

describe('pairing — código curto de sessão Pit Wall <-> Piloto (XXX-999)', () => {
  it('formata automaticamente entradas em minúsculas, sem hífen ou com espaços', () => {
    expect(formatPairingCode('rbc428')).toBe('RBC-428');
    expect(formatPairingCode('  rbc 402 ')).toBe('RBC-402');
    expect(formatPairingCode('krt-739')).toBe('KRT-739');
    expect(formatPairingCode('ab')).toBe('AB');
    expect(formatPairingCode('rbc-428999')).toBe('RBC-428');
  });

  it('valida códigos evitando caracteres ambíguos (0/O e 1/I) no modo estrito', () => {
    expect(isValidPairingCode('RBC-428')).toBe(true);
    expect(isValidPairingCode('rbc428')).toBe(true);
    expect(isValidPairingCode('KRT-739')).toBe(true);

    // Rejeita letras ambíguas O e I
    expect(isValidPairingCode('RBO-428')).toBe(false);
    expect(isValidPairingCode('RBI-428')).toBe(false);

    // Rejeita dígitos ambíguos 0 e 1 no modo estrito padrão
    expect(isValidPairingCode('RBC-402')).toBe(false);
    expect(isValidPairingCode('RBC-412')).toBe(false);

    // Aceita códigos manuais com dígito 0/1 quando strictUnambiguous = false
    expect(isValidPairingCode('RBC-402', { strictUnambiguous: false })).toBe(true);

    // Rejeita formatos inválidos
    expect(isValidPairingCode('')).toBe(false);
    expect(isValidPairingCode('RB-428')).toBe(false);
    expect(isValidPairingCode('123-ABC')).toBe(false);
    expect(isValidPairingCode('RBC-4289')).toBe(false);
  });

  it('gera códigos deterministicamente sem nunca emitir 0, 1, O ou I', () => {
    const seq = [0, 0.25, 0.5, 0.75, 0.99, 0.1];
    let cursor = 0;
    const deterministicRng = () => seq[cursor++ % seq.length]!;

    const generated = generatePairingCode({ random: deterministicRng });
    expect(isValidPairingCode(generated)).toBe(true);
    expect(generated).not.toMatch(/[01OI]/);

    // Gera 100 códigos com prefixo RBC e garante 100% válidos sem caracteres ambíguos
    for (let i = 0; i < 100; i++) {
      const code = generatePairingCode({ prefix: 'RBC' });
      expect(code.startsWith('RBC-')).toBe(true);
      expect(isValidPairingCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OI]/);
    }

    expect(PAIRING_LETTER_ALPHABET).not.toContain('O');
    expect(PAIRING_LETTER_ALPHABET).not.toContain('I');
    expect(PAIRING_DIGIT_ALPHABET).not.toContain('0');
    expect(PAIRING_DIGIT_ALPHABET).not.toContain('1');

    expect(() => generatePairingCode({ prefix: 'RBO' })).toThrow();
    expect(() => generatePairingCode({ prefix: 'RB' })).toThrow();
  });
});
