Scrivi `media_mobile(valori, k)`, che restituisce la lista delle medie mobili semplici con finestra `k` sulla lista di numeri `valori`.
- Il risultato ha `len(valori) - k + 1` elementi: la media di `valori[0:k]`, poi di `valori[1:k+1]`, e così via.
- Se `k` è maggiore della lunghezza della lista, il risultato è una lista vuota.
- Se `k` non è un intero positivo si solleva `ValueError`.
- Le medie sono `float`.

--- test
import unittest
from soluzione import media_mobile


class ProvaMediaMobile(unittest.TestCase):
    def test_finestra_due(self):
        self.assertEqual(media_mobile([1, 2, 3, 4], 2), [1.5, 2.5, 3.5])

    def test_finestra_intera(self):
        self.assertEqual(media_mobile([2, 4, 6], 3), [4.0])

    def test_finestra_troppo_grande(self):
        self.assertEqual(media_mobile([1, 2], 3), [])

    def test_finestra_non_valida(self):
        with self.assertRaises(ValueError):
            media_mobile([1, 2, 3], 0)
        with self.assertRaises(ValueError):
            media_mobile([1, 2, 3], -1)


if __name__ == "__main__":
    unittest.main()
--- riferimento
def media_mobile(valori, k):
    if not isinstance(k, int) or isinstance(k, bool) or k <= 0:
        raise ValueError("k deve essere un intero positivo")
    return [sum(valori[i:i + k]) / k for i in range(len(valori) - k + 1)]
