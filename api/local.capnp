using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
    services = [(name = "poker", worker = (
        compatibilityDate = "2026-12-21",
        modules = [
            (name = "api/local.js", esModule = embed "local.js"),
            (name = "api/main.js", esModule = embed "main.js")
        ],
        bindings = [(name = "TABLES", durableObjectNamespace = "Table")],
        durableObjectNamespaces = [(className = "Table", uniqueKey = "poker-local", enableSql = true)],
        durableObjectStorage = (localDisk = "storage"),
    )), (name = "storage", disk = (writable = true))],
    sockets = [(name = "http", address = "127.0.0.1:8787", http = (), service = "poker")],
);
