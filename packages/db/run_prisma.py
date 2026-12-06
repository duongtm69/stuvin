import pty, os, sys, time
def run():
  pid, fd = pty.fork()
  if pid == 0:
    os.execvp("pnpm", ["pnpm", "prisma", "migrate", "dev", "--name", "phase3_1_api_semantics"])
  else:
    time.sleep(2)
    os.write(fd, b"y\n")
    while True:
      try:
        data = os.read(fd, 1024)
        if not data: break
        sys.stdout.write(data.decode())
      except OSError:
        break
run()
