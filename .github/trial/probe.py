# Which TLS library of the system a plain program can load on a Mac, and what it can do.
import ctypes as C, glob, os, re, socket, subprocess, sys
NAMES = re.findall(r'"(\w+)"', open(sys.argv[1]).read().split("const names = [")[1].split("]")[0])
NAMES += ["X509_VERIFY_PARAM_set_hostflags", "SSL_CTX_load_verify_locations", "OpenSSL_version", "SSL_get_version", "SSL_set_fd", "SSL_connect"]
print("python", sys.executable, os.uname().release)
pid = lambda f: subprocess.run([sys.executable, __file__, sys.argv[1], f], capture_output=True, text=True)
if len(sys.argv) == 2:
    mac = ["/usr/lib/libssl.%d.dylib" % n for n in range(35, 70)] + ["/usr/lib/libssl.dylib", "/usr/lib/libboringssl.dylib", "libssl.3.dylib", "/opt/homebrew/lib/libssl.3.dylib"]
    for f in mac if sys.platform == "darwin" else ["libssl.so.3"]:
        r = pid(f)
        if r.returncode != 3: print("==", f, "code", r.returncode, "\n" + r.stdout + r.stderr[-300:])
    for p in ["/etc/ssl/cert.pem", "/private/etc/ssl"]: print(p, os.path.exists(p) and (os.path.getsize(p), os.listdir(p) if os.path.isdir(p) else ""))
    for p in ["/usr/bin/curl", "/usr/bin/ssh", "/usr/bin/openssl", "/usr/bin/nc"]:
        if sys.platform == "darwin": print(subprocess.run(["otool", "-L", p], capture_output=True, text=True).stdout)
    print(subprocess.run(["curl", "--version"], capture_output=True, text=True).stdout[:200])
    sys.exit()
try: L = C.CDLL(sys.argv[2])
except OSError as e: sys.exit(3)
has = []
for n in NAMES:
    try: getattr(L, n); has.append(n)
    except AttributeError: print("  lacks", n)
def f(n, *a, r=C.c_void_p):
    g = getattr(L, n); g.restype = r; return g(*a)
p, s = C.c_void_p, C.c_char_p
if "OpenSSL_version" in has: print(" ", f("OpenSSL_version", 0, r=s))
for host, name in [("github.com", "github.com"), ("github.com", "pypi.org")]:
    c = p(f("SSL_CTX_new", p(f("TLS_client_method"))))
    print("  least TLS 1.2:", f("SSL_CTX_ctrl", c, 123, C.c_long(0x303), None, r=C.c_long), "usual paths:", f("SSL_CTX_set_default_verify_paths", c, r=C.c_int))
    x = p(f("SSL_new", c)); f("SSL_ctrl", x, 55, C.c_long(0), s(name.encode()))
    print("  name:", f("SSL_set1_host", x, s(name.encode()), r=C.c_int))
    k = socket.create_connection((host, 443), 10); f("SSL_set_fd", x, k.fileno())
    print("  connect:", f("SSL_connect", x, r=C.c_int), f("SSL_get_version", x, r=s), "check:", f("SSL_get_verify_result", x, r=C.c_long))
