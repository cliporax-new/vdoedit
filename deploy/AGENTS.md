- VPS images use Nitro's node-server preset through NITRO_PRESET, preserving the default Lovable target.
- Keep runtime credentials in /etc/daniel-studio, outside uploaded source archives.
- Website containers use explicit DNS resolvers because the VPS host's default resolvers intermittently time out on payment requests.
- Build the upload archive from the project root and confirm it contains `deploy/compose.yaml` before uploading, because the deploy step deletes the server's source copy first and a wrong archive leaves the server without a buildable tree.- The VPS website.env uses this project's own Cloud URL/publishable key and LOVABLE_API_KEY (no detect-text relay or other project's backend), so AI and data bill to this project's workspace.
- From the sandbox, set eth0 MTU to 1280 and use KexAlgorithms=curve25519-sha256 for VPS SSH/scp (89.251.29.182), because larger packets stall on that route.

- deploy/Caddyfile is the source for /etc/daniel-studio/Caddyfile: compression, immutable /assets caching and no HTTP/3, because uncompressed bundles and lossy UDP made the site slow and Detect uploads time out.
- The VPS host keeps BBR and TCP MTU probing on in /etc/sysctl.d/99-daniel-studio.conf, because the route shows packet loss.
