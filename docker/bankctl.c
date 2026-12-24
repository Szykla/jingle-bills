/* bankctl launcher. OpenShell matches the executable that opens a connection or one of its parents,
 * and a script counts as its interpreter. A lease naming python3.12 would open the door to any Python
 * code in the sandbox, so the lease names this binary instead: static (LD_PRELOAD does nothing) and it
 * passes only BANK_* variables to one fixed, root-owned script. */
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

int main(int argc, char **argv) {
    char *env[16], *args[8] = {"/usr/bin/python3", "-I", "-S", "/usr/local/lib/bankctl.py"};
    int n = 0, a = 4, st;
    for (char **e = environ; *e && n < 15; e++)
        if (!strncmp(*e, "BANK_", 5)) env[n++] = *e;
    env[n] = NULL;
    for (int i = 1; i < argc && a < 7; i++) args[a++] = argv[i];
    args[a] = NULL;
    pid_t p = fork();
    if (p < 0) { perror("bankctl"); return 1; }
    if (p == 0) { execve(args[0], args, env); perror("bankctl"); _exit(127); }
    if (waitpid(p, &st, 0) < 0) return 1;
    return WIFEXITED(st) ? WEXITSTATUS(st) : 1;
}
