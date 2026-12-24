# elf-sandbox: the one image all three elves run in. OpenShell only lets a policy name binaries that
# exist in the image, so every tool an elf may use is installed here.
FROM nvcr.io/nvidia/base/ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev
COPY bankctl.c /bankctl.c
RUN gcc -static -Os -Wall -Werror -o /bankctl /bankctl.c

FROM nvcr.io/nvidia/base/ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl python3 poppler-utils zbar-tools \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /bankctl /usr/local/bin/bankctl
COPY bankctl.py /usr/local/lib/bankctl.py
RUN chmod 0755 /usr/local/bin/bankctl && chmod 0644 /usr/local/lib/bankctl.py
# Landlock (hard_requirement) needs every path a policy names to exist when the sandbox starts.
# Folders an elf only reads belong to root; folders it writes belong to the sandbox user.
RUN id sandbox >/dev/null 2>&1 || useradd -m -d /sandbox -s /bin/sh sandbox
RUN rm -f /sandbox/.profile /sandbox/.bashrc /sandbox/.bash_logout
RUN mkdir -p /sandbox/inbox /sandbox/intents /sandbox/books /sandbox/approved /sandbox/out /sandbox/proposals /sandbox/receipts \
 && chown root:root /sandbox/inbox /sandbox/intents /sandbox/books /sandbox/approved \
 && chmod 0755 /sandbox /sandbox/inbox /sandbox/intents /sandbox/books /sandbox/approved \
 && chown sandbox:sandbox /sandbox/out /sandbox/proposals /sandbox/receipts
