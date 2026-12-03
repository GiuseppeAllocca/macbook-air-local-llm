# Lanciatore dei test Python del banco (lo chiama prova.mjs dentro sandbox-exec): unittest su prova_test.py nella cartella corrente.
# I test girano in un processo figlio; il padre lo ferma se supera la memoria o il tempo. Su macOS `ulimit -v` non è applicato,
# e un filo di controllo dentro lo stesso processo resterebbe fermo durante un'unica allocazione enorme fatta in C.
import ctypes, os, signal, sys, time

LIMITE_MB, SECONDI = 512, 20
LIBC = ctypes.CDLL(None)


def memoria_mb(pid):
    # proc_pid_rusage con rusage_info_v0: 16 byte di uuid, poi campi a 64 bit; resident_size è il nono, phys_footprint il decimo
    buf = (ctypes.c_uint64 * 12)()
    if LIBC.proc_pid_rusage(pid, 0, ctypes.byref(buf)) != 0:
        return 0
    return max(buf[8], buf[9]) / 1048576


pid = os.fork()
if pid == 0:
    # corretto il 2026-11-30, dopo le prove: prima unittest.main(), che usciva con 0 anche quando soluzione.py chiamava sys.exit(0)
    # all'import, senza eseguire test. Ora caricamento ed esecuzione espliciti: SystemExit durante import o test è un fallimento,
    # e si esce con 0 solo se almeno un test è stato eseguito e sono passati tutti. L'output resta quello di unittest
    # («Ran N tests», «FAILED (...)», «FAIL: test_x»), che prova.mjs legge.
    import unittest
    sys.path.insert(0, os.getcwd())
    try:
        suite = unittest.TestLoader().loadTestsFromName('prova_test')
        esito = unittest.TextTestRunner(verbosity=2).run(suite)
        ok = esito.testsRun > 0 and esito.wasSuccessful()
    except SystemExit as e:
        print(f'La soluzione o i test hanno chiamato sys.exit({e.code}): test non eseguiti.', file=sys.stderr, flush=True)
        ok = False
    sys.stdout.flush(); sys.stderr.flush()
    os._exit(0 if ok else 1)

fine = time.monotonic() + SECONDI
while True:
    finito, stato = os.waitpid(pid, os.WNOHANG)
    if finito:
        codice = os.waitstatus_to_exitcode(stato)
        sys.exit(codice if codice >= 0 else 1)
    motivo = None
    if memoria_mb(pid) > LIMITE_MB:
        motivo = f'I test usano più di {LIMITE_MB} MB di memoria: interrotti.'
    elif time.monotonic() > fine:
        motivo = f'I test non finiscono entro {SECONDI} secondi.'
    if motivo:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
        print(motivo, flush=True)
        sys.exit(124)
    time.sleep(0.02)
