Scrivi `luhnValido(s: string): boolean`, che dice se una stringa di cifre supera il controllo di Luhn (la cifra di controllo dei numeri delle carte di credito).
- Gli spazi si ignorano; qualsiasi altro carattere che non sia una cifra rende la stringa non valida.
- Servono almeno due cifre: con meno il risultato è `false`.
- Controllo di Luhn: partendo dalla cifra più a destra, si raddoppia una cifra sì e una no, a partire dalla seconda; se il doppio supera 9 si sottrae 9; la stringa è valida se la somma di tutte le cifre è un multiplo di 10.

--- test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luhnValido } from './soluzione.ts';

test('numeri validi', () => {
  assert.equal(luhnValido('79927398713'), true);
  assert.equal(luhnValido('4539 3195 0343 6467'), true);
});

test('numeri non validi', () => {
  assert.equal(luhnValido('79927398710'), false);
  assert.equal(luhnValido('8273 1232 7352 0569'), false);
});

test('meno di due cifre', () => {
  assert.equal(luhnValido('0'), false);
  assert.equal(luhnValido(' 5 '), false);
});

test('caratteri non ammessi', () => {
  assert.equal(luhnValido('055-444-285'), false);
  assert.equal(luhnValido('059a'), false);
});
--- riferimento
export function luhnValido(s: string): boolean {
  const t = s.replace(/ /g, '');
  if (t.length < 2 || !/^\d+$/.test(t)) return false;
  let somma = 0;
  for (let i = 0; i < t.length; i++) {
    let d = Number(t[t.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    somma += d;
  }
  return somma % 10 === 0;
}
