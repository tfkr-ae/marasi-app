export const MARASI_API = {
    marasi: {
        type: "namespace",
        details: "The global library exposing proxy functionality and sub-libraries.",
        children: {
            log: {
                type: "method",
                args: '("${1:message}", "${2:INFO}") -- INFO | WARN | ERROR',
                argLabel: "(str, str)",
                returnType: "void",
                details: "Writes a message to the proxy's log."
            },
            scope: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "scope.Scope",
                details: "The open project's scope."
            },
            waypoints: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "waypoints",
                details: "The open project's hosts-style waypoints."
            },
            id: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "string",
                details: "Returns this extension installation's UUID."
            },
            state: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "state",
                details: "Key-value state shared by this extension's hooks and routes, cleared on reload."
            },
            secrets: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "secrets",
                details: "Read-only access to the secrets manifest.json declares."
            },
            settings: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "settings",
                details: "Read-only access to the settings manifest.json declares."
            },
            documents: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "documents",
                details: "This extension's stored documents. Routes only."
            },
            traffic: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "traffic",
                details: "Stored traffic, its notes, metadata and highlights. Routes only."
            },
            websocket: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "websocket",
                details: "Stored WebSocket connections and messages. Routes only. Needs traffic:read."
            },
            streams: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "streams",
                details: "Stored stream messages of streamed pairs (gRPC, gRPC-Web, Connect, SSE, NDJSON). Routes only. Needs traffic:read."
            },
            logbook: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "logbook",
                details: "Test cases and findings. Routes only."
            },
            launchpad: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "launchpad",
                details: "Launchpads and their entries. Routes only."
            },
            request_builder: {
                type: "method",
                args: "(${1:request})",
                argLabel: "(Request | nil)",
                returnType: "RequestBuilder",
                details: "Creates a request builder, optionally from an existing request. Needs the network permission."
            },
            emit: {
                type: "method",
                args: '("${1:event}", ${2:payload})',
                argLabel: "(str, any)",
                returnType: "void",
                details: "Sends a live extension event with an optional JSON payload of at most 64 KiB. Reserved events: notify ({ message, open? }) and badge ({ count?, dot?, tone? })."
            },
            dispatch: {
                type: "method",
                args: '("${1:route_name}", ${2:payload})',
                argLabel: "(str, any?)",
                returnType: "boolean",
                details: "Asynchronously dispatches a JSON payload (up to 256 KiB) from hooks.lua to a named route in routes.lua without blocking traffic. Hooks only."
            },
            error: {
                type: "method",
                args: '("${1:code}", "${2:message}", ${3:400})',
                argLabel: "(str, str, int)",
                returnType: "void",
                details: "Ends the extension route with an HTTP refusal, 400 to 599 except 401. Routes only."
            },
            bytes: {
                type: "method",
                args: '("${1:data}")',
                argLabel: "(str)",
                returnType: "any",
                details: "Wraps raw bytes so they encode to JSON as base64."
            },
            empty_object: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "any",
                details: "A value that encodes to JSON {}; an empty Lua table encodes to []."
            },
            null: { type: "property", returnType: "any", details: "Encodes to JSON null." },

            utils: {
                type: "namespace",
                details: "General utility functions.",
                children: {
                    uuid: {
                        type: "method",
                        args: "()",
                        argLabel: "()",
                        returnType: "string",
                        details: "Generates a new UUIDv7 and returns it as a string."
                    },
                    timestamp: {
                        type: "method",
                        args: "()",
                        argLabel: "()",
                        returnType: "number",
                        details: "Returns the current time as a Unix timestamp in milliseconds."
                    },
                    sleep: {
                        type: "method",
                        args: "(${1:ms})",
                        argLabel: "(int)",
                        returnType: "void",
                        details: "Pauses the execution for a given number of milliseconds."
                    },
                    cookie: {
                        type: "method",
                        args: '("${1:name}", "${2:value}")',
                        argLabel: "(str, str)",
                        returnType: "http.Cookie",
                        details: "Creates a new cookie object."
                    },
                    url: {
                        type: "method",
                        args: '("${1:url_string}")',
                        argLabel: "(str)",
                        returnType: "url.URL",
                        details: "Creates a new URL object from a string."
                    },
                },
            },
            strings: {
                type: "namespace",
                details: "String manipulation functions.",
                children: {
                    upper: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Converts a string to uppercase."
                    },
                    lower: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Converts a string to lowercase."
                    },
                    reverse: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Reverses a string."
                    },
                    len: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "number",
                        details: "Returns the length of a string."
                    },
                    replace: {
                        type: "method",
                        args: '("${1:str}", "${2:target}", "${3:replacement}")',
                        argLabel: "(str, str, str)",
                        returnType: "string",
                        details: "Replaces all occurrences of a substring with another string."
                    },
                    contains: {
                        type: "method",
                        args: '("${1:str}", "${2:substr}")',
                        argLabel: "(str, str)",
                        returnType: "boolean",
                        details: "Checks if a string contains a substring."
                    },
                    has_prefix: {
                        type: "method",
                        args: '("${1:str}", "${2:prefix}")',
                        argLabel: "(str, str)",
                        returnType: "boolean",
                        details: "Checks if a string starts with a prefix."
                    },
                    has_suffix: {
                        type: "method",
                        args: '("${1:str}", "${2:suffix}")',
                        argLabel: "(str, str)",
                        returnType: "boolean",
                        details: "Checks if a string ends with a suffix."
                    },
                    split: {
                        type: "method",
                        args: '("${1:str}", "${2:separator}")',
                        argLabel: "(str, str)",
                        returnType: "table",
                        details: "Splits a string by a separator."
                    },
                    trim: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Removes leading and trailing whitespace from a string."
                    },
                    substring: {
                        type: "method",
                        args: '("${1:str}", ${2:start}, ${3:end})',
                        argLabel: "(str, int, int)",
                        returnType: "string",
                        details: "Returns a substring of a string (0-based start, exclusive end)."
                    },
                    format: {
                        type: "method",
                        args: '("${1:%s}", ${2:value})',
                        argLabel: "(str, ...)",
                        returnType: "string",
                        details: "Formats values with %s, %d, %f, %x, %X, %q and %%."
                    },
                    index: {
                        type: "method",
                        args: '("${1:str}", "${2:substr}")',
                        argLabel: "(str, str)",
                        returnType: "number",
                        details: "Returns the 0-based byte index of the first occurrence of a substring, or -1."
                    },
                    last_index: {
                        type: "method",
                        args: '("${1:str}", "${2:substr}")',
                        argLabel: "(str, str)",
                        returnType: "number",
                        details: "Returns the 0-based byte index of the last occurrence of a substring, or -1."
                    },
                    join: {
                        type: "method",
                        args: '(${1:items}, "${2:separator}")',
                        argLabel: "(table, str)",
                        returnType: "string",
                        details: "Joins an array of strings or numbers with a separator."
                    },
                    repeat: {
                        type: "method",
                        args: '("${1:str}", ${2:count})',
                        argLabel: "(str, int)",
                        returnType: "string",
                        details: "Repeats a string. repeat is a Lua keyword, so it is called as marasi.strings[\"repeat\"](str, count)."
                    },
                    trim_prefix: {
                        type: "method",
                        args: '("${1:str}", "${2:prefix}")',
                        argLabel: "(str, str)",
                        returnType: "string",
                        details: "Removes a prefix from a string, if present."
                    },
                    trim_suffix: {
                        type: "method",
                        args: '("${1:str}", "${2:suffix}")',
                        argLabel: "(str, str)",
                        returnType: "string",
                        details: "Removes a suffix from a string, if present."
                    },
                },
            },
            regex: {
                type: "namespace",
                details: "Go RE2 regular expressions.",
                children: {
                    compile: {
                        type: "method",
                        args: '("${1:pattern}")',
                        argLabel: "(str)",
                        returnType: "regexp.Regexp",
                        details: "Compiles a pattern into a reusable regular expression."
                    },
                    match: {
                        type: "method",
                        args: '("${1:pattern}", "${2:str}")',
                        argLabel: "(str, str)",
                        returnType: "boolean",
                        details: "Checks if a string matches a pattern."
                    },
                },
            },
            random: {
                type: "namespace",
                details: "Random data generation functions.",
                children: {
                    int: {
                        type: "method",
                        args: "(${1:min}, ${2:max})",
                        argLabel: "(int, int)",
                        returnType: "number",
                        details: "Returns a random integer in a given range."
                    },
                    string: {
                        type: "method",
                        args: "(${1:length})",
                        argLabel: "(int)",
                        returnType: "string",
                        details: "Returns a random string of a given length, using an optional charset."
                    },
                },
            },
            encoding: {
                type: "namespace",
                details: "Encoding and decoding utilities.",
                children: {
                    base64: {
                        type: "namespace",
                        details: "Base64 encoding and decoding.",
                        children: {
                            encode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Encodes a string using base64."
                            },
                            decode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Decodes a base64 encoded string."
                            },
                        },
                    },
                    hex: {
                        type: "namespace",
                        details: "Hexadecimal encoding and decoding.",
                        children: {
                            encode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Encodes a string using hexadecimal."
                            },
                            decode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Decodes a hexadecimal encoded string."
                            },
                        },
                    },
                    url: {
                        type: "namespace",
                        details: "URL encoding and decoding.",
                        children: {
                            encode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Encodes a string for use in a URL query."
                            },
                            decode: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Decodes a URL encoded string."
                            },
                        },
                    },
                    html: {
                        type: "namespace",
                        details: "HTML escaping and unescaping.",
                        children: {
                            escape: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Escapes a string for use in HTML."
                            },
                            unescape: {
                                type: "method",
                                args: '("${1:str}")',
                                argLabel: "(str)",
                                returnType: "string",
                                details: "Unescapes an HTML escaped string."
                            },
                        },
                    },
                    json: {
                        type: "namespace",
                        details: "JSON encoding and decoding.",
                        children: {
                            encode: {
                                type: "method",
                                args: "(${1:val})",
                                argLabel: "(any)",
                                returnType: "string",
                                details: "Encodes a Lua value to a JSON string."
                            },
                            decode: {
                                type: "method",
                                args: '("${1:json_str}")',
                                argLabel: "(str)",
                                returnType: "any",
                                details: "Decodes a JSON string to a Lua value."
                            },
                        },
                    },
                },
            },
            crypto: {
                type: "namespace",
                details: "Cryptographic hashing and encryption functions.",
                children: {
                    md5: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Calculates the MD5 hash of a given string."
                    },
                    sha1: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Calculates the SHA1 hash of a given string."
                    },
                    sha256: {
                        type: "method",
                        args: '("${1:str}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Calculates the SHA256 hash of a given string."
                    },
                    hmac_sha256: {
                        type: "method",
                        args: '("${1:secret}", "${2:msg}")',
                        argLabel: "(str, str)",
                        returnType: "string",
                        details: "Calculates the HMAC-SHA256 of a message with a given secret."
                    },
                    aes: {
                        type: "namespace",
                        details: "AES encryption and decryption utilities.",
                        children: {
                            generate_key: {
                                type: "method",
                                args: "(${1:32})",
                                argLabel: "(int)",
                                returnType: "string",
                                details: "Generates a new AES key of a specified length (16, 24, or 32 bytes)."
                            },
                            gcm: {
                                type: "namespace",
                                details: "AES-GCM (Galois/Counter Mode) operations.",
                                children: {
                                    generate_iv: {
                                        type: "method",
                                        args: "()",
                                        argLabel: "()",
                                        returnType: "string",
                                        details: "Generates a 12-byte initialization vector suitable for AES-GCM."
                                    },
                                    encrypt: {
                                        type: "method",
                                        args: '("${1:hex_key}", "${2:plain}", "${3:hex_iv}")',
                                        argLabel: "(hex, str, hex)",
                                        returnType: "string",
                                        details: "Encrypts plaintext using AES-GCM. Key and IV must be hex encoded."
                                    },
                                    decrypt: {
                                        type: "method",
                                        args: '("${1:hex_key}", "${2:hex_cipher}", "${3:hex_iv}")',
                                        argLabel: "(hex, hex, hex)",
                                        returnType: "string",
                                        details: "Decrypts hex-encoded ciphertext using AES-GCM. Key, ciphertext, and IV must be hex encoded."
                                    },
                                },
                            },
                            cbc: {
                                type: "namespace",
                                details: "AES-CBC (Cipher Block Chaining) operations.",
                                children: {
                                    generate_iv: {
                                        type: "method",
                                        args: "()",
                                        argLabel: "()",
                                        returnType: "string",
                                        details: "Generates a 16-byte initialization vector suitable for AES-CBC."
                                    },
                                    encrypt: {
                                        type: "method",
                                        args: '("${1:hex_key}", "${2:plain}", "${3:hex_iv}")',
                                        argLabel: "(hex, str, hex)",
                                        returnType: "string",
                                        details: "Encrypts plaintext using AES-CBC with PKCS7 padding. Key and IV must be hex encoded."
                                    },
                                    decrypt: {
                                        type: "method",
                                        args: '("${1:hex_key}", "${2:hex_cipher}", "${3:hex_iv}")',
                                        argLabel: "(hex, hex, hex)",
                                        returnType: "string",
                                        details: "Decrypts hex-encoded ciphertext using AES-CBC. Key, ciphertext, and IV must be hex encoded."
                                    },
                                },
                            },
                        },
                    },
                    rsa: {
                        type: "namespace",
                        details: "RSA encryption and decryption operations.",
                        children: {
                            generate_pair: {
                                type: "method",
                                args: "(${1:2048})",
                                argLabel: "(int)",
                                returnType: "string, string",
                                details: "Generates a new RSA private/public key pair."
                            },
                            encrypt: {
                                type: "method",
                                args: '("${1:hex_pub_key}", "${2:plain}")',
                                argLabel: "(hex, str)",
                                returnType: "string",
                                details: "Encrypts plaintext using RSA with OAEP padding. The public key must be hex encoded."
                            },
                            decrypt: {
                                type: "method",
                                args: '("${1:hex_priv_key}", "${2:hex_cipher}")',
                                argLabel: "(hex, hex)",
                                returnType: "string",
                                details: "Decrypts hex-encoded ciphertext using RSA with OAEP padding. The private key and ciphertext must be hex encoded."
                            },
                        },
                    },
                    ed25519: {
                        type: "namespace",
                        details: "Ed25519 signing and verification operations.",
                        children: {
                            generate_pair: {
                                type: "method",
                                args: "()",
                                argLabel: "()",
                                returnType: "string, string",
                                details: "Generates a new Ed25519 private/public key pair."
                            },
                            sign: {
                                type: "method",
                                args: '("${1:hex_priv_key}", "${2:msg}")',
                                argLabel: "(hex, str)",
                                returnType: "string",
                                details: "Calculates the signature of a message. The private key must be hex encoded; returns a hex signature."
                            },
                            verify: {
                                type: "method",
                                args: '("${1:hex_pub_key}", "${2:msg}", "${3:hex_sig}")',
                                argLabel: "(hex, str, hex)",
                                returnType: "boolean",
                                details: "Checks if a signature is valid. The public key and signature must be hex encoded."
                            },
                        },
                    },
                },
            },
        },
    },
};

export const TYPE_DEFINITIONS = {
    "websocket.Message": {
        methods: {
            id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the unique identifier for the WebSocket message." },
            connection_id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the live WebSocket connection ID." },
            request_id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the HTTP upgrade request ID for this connection." },
            direction: { args: "()", argLabel: "()", returnType: "string", details: "Returns client or server depending on message direction." },
            opcode: { args: "()", argLabel: "()", returnType: "number", details: "Returns the message opcode: the opcode of its first frame." },
            set_opcode: { args: "(${1:opcode})", argLabel: "(int)", returnType: "void", details: "Sets the message opcode." },
            payload: { args: "()", argLabel: "()", returnType: "string", details: "Returns the whole message payload, uncompressed, as a string." },
            set_payload: { args: '("${1:payload}")', argLabel: "(str)", returnType: "void", details: "Replaces the whole message payload, uncompressed." },
            length: { args: "()", argLabel: "()", returnType: "number", details: "Returns the length of the whole uncompressed message payload in bytes." },
            frame_count: { args: "()", argLabel: "()", returnType: "number", details: "Returns how many frames carried the message on the wire." },
            compressed: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns whether the message was compressed with permessage-deflate on the wire. payload() is always uncompressed." },
            is_binary: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns true when the opcode is binary." },
            metadata: { args: "()", argLabel: "()", returnType: "table", details: "Returns message metadata." },
            set_metadata: { args: "(${1:meta_table})", argLabel: "(table)", returnType: "void", details: "Sets extension-specific metadata on the message." },
            drop: { args: "()", argLabel: "()", returnType: "void", details: "Marks the message to be dropped; it will not be forwarded." },
            skip: { args: "()", argLabel: "()", returnType: "void", details: "Stops later extension processing while still forwarding the message." },
        },
    },

    "stream.Message": {
        methods: {
            id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the message's UUID." },
            pair_id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the UUID of the request/response pair whose body carries the message." },
            direction: { args: "()", argLabel: "()", returnType: "string", details: "Returns the direction that carries the message: request (from the client) or response (from the origin)." },
            framing: { args: "()", argLabel: "()", returnType: "string", details: "Returns the direction's message framing, such as grpc." },
            flags: { args: "()", argLabel: "()", returnType: "number", details: "Returns the envelope's flags byte." },
            payload: { args: "()", argLabel: "()", returnType: "string", details: "Returns the payload without its envelope, decompressed when compressed() is true and the encoding is gzip or deflate; as it is on the wire when editable() is false." },
            text: { args: "()", argLabel: "()", returnType: "string", details: "Returns the payload's text form: protoscope text for a protobuf gRPC, gRPC-Web or Connect message, or the JSON text. nil when the message has no text form or editable() is false." },
            set_payload: { args: '("${1:payload}")', argLabel: "(str)", returnType: "void", details: "Replaces the payload; the envelope's length follows it. An edited compressed message goes out uncompressed. Ignored, with a proxy log, when editable() is false or a declared length would change." },
            set_text: { args: '("${1:text}")', argLabel: "(str)", returnType: "void", details: "Replaces the payload with what its text form (as text() shows it) encodes to. Raises an error naming the line and column for text that doesn't parse, or for a message with no text form; pcall it to recover." },
            length: { args: "()", argLabel: "()", returnType: "number", details: "Returns the payload length in bytes." },
            compressed: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns whether the envelope's compressed flag is set: the message is compressed on the wire with encoding()." },
            encoding: { args: "()", argLabel: "()", returnType: "string", details: "Returns the per-message encoding from grpc-encoding or connect-content-encoding, such as gzip; empty when the head names none." },
            editable: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns whether set_payload and set_text can change the message: false when it is compressed with an encoding other than gzip or deflate." },
            metadata: { args: "()", argLabel: "()", returnType: "table", details: "Returns the message metadata, keyed by extension name." },
            set_metadata: { args: "(${1:meta_table})", argLabel: "(table)", returnType: "void", details: "Merges a key-value table into this extension's metadata on the message." },
            drop: { args: "()", argLabel: "()", returnType: "void", details: "Marks the message to be dropped instead of forwarded. Ignored, with a proxy log, on a direction whose head declares a length." },
            skip: { args: "()", argLabel: "()", returnType: "void", details: "Stops later extension processing while still forwarding the message." },
        },
    },

    "http.Request": {
        methods: {
            id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the unique identifier for the request." },
            method: { args: "()", argLabel: "()", returnType: "string", details: "Returns the HTTP method (e.g., GET, POST)." },
            url: { args: "()", argLabel: "()", returnType: "url.URL", details: "Returns the URL object associated with the request." },
            path: { args: "()", argLabel: "()", returnType: "string", details: "Returns the path component of the request URL." },
            host: { args: "()", argLabel: "()", returnType: "string", details: "Returns the host header or URL host." },
            set_host: { args: '("${1:host}")', argLabel: "(str)", returnType: "void", details: "Sets the host for the request." },
            scheme: { args: "()", argLabel: "()", returnType: "string", details: "Returns the protocol scheme (http or https)." },
            proto: { args: "()", argLabel: "()", returnType: "string", details: "Returns the protocol version as Go names it (e.g., HTTP/1.1, HTTP/2.0)." },
            protocol: { args: "()", argLabel: "()", returnType: "string", details: "Returns the request's protocol on the client leg, http/1.1 or h2. Read-only." },
            remote_addr: { args: "()", argLabel: "()", returnType: "string", details: "Returns the IP address of the client that sent the request." },
            body: { args: "()", argLabel: "()", returnType: "string", details: "Returns the request body as a string." },
            set_body: { args: '("${1:body}")', argLabel: "(str)", returnType: "void", details: "Replaces the request body with the given string." },
            headers: { args: "()", argLabel: "()", returnType: "http.Header", details: "Returns the request headers object." },
            content_type: { args: "()", argLabel: "()", returnType: "string", details: "Returns the value of the Content-Type header." },
            cookie: { args: '("${1:name}")', argLabel: "(str)", returnType: "http.Cookie", details: "Returns a cookie object by name if it exists." },
            set_cookie: { args: "(${1:cookie_obj})", argLabel: "(Cookie)", returnType: "void", details: "Adds or updates a cookie in the request." },
            cookies: { args: "()", argLabel: "()", returnType: "[]http.Cookie", details: "Returns a table containing all cookies in the request." },
            set_cookies: { args: "(${1:cookies_table})", argLabel: "(table)", returnType: "void", details: "Replaces all cookies in the request with the provided table." },
            metadata: { args: "()", argLabel: "()", returnType: "table", details: "Returns the extension-specific metadata for this request." },
            set_metadata: { args: "(${1:meta_table})", argLabel: "(table)", returnType: "void", details: "Sets the extension-specific metadata for this request." },
            set_highlight: { args: "(${1:3})", argLabel: "(int | nil)", returnType: "void", details: "Sets the pair's highlight, 1 to 8, or clears it with nil." },
            drop: { args: "()", argLabel: "()", returnType: "void", details: "Marks the request to be dropped; it will not be forwarded." },
            skip: { args: "()", argLabel: "()", returnType: "void", details: "Marks the request to be skipped by subsequent extensions." },
        },
    },

    "http.Response": {
        methods: {
            id: { args: "()", argLabel: "()", returnType: "string", details: "Returns the unique identifier of the associated request." },
            method: { args: "()", argLabel: "()", returnType: "string", details: "Returns the HTTP method of the associated request." },
            url: { args: "()", argLabel: "()", returnType: "url.URL", details: "Returns the URL of the associated request." },
            status: { args: "()", argLabel: "()", returnType: "string", details: "Returns the HTTP status line (e.g., '200 OK')." },
            status_code: { args: "()", argLabel: "()", returnType: "number", details: "Returns the numeric HTTP status code." },
            protocol: { args: "()", argLabel: "()", returnType: "string", details: "Returns the response's protocol on the origin leg, http/1.1 or h2. Read-only." },
            set_status_code: { args: "(${1:code})", argLabel: "(int)", returnType: "void", details: "Sets the HTTP status code for the response." },
            length: { args: "()", argLabel: "()", returnType: "number", details: "Returns the content length of the response body." },
            body: { args: "()", argLabel: "()", returnType: "string", details: "Returns the response body as a string." },
            request: { args: "()", argLabel: "()", returnType: "http.Request", details: "Returns the original request object associated with this response." },
            set_body: { args: '("${1:body}")', argLabel: "(str)", returnType: "void", details: "Replaces the response body with the given string." },
            headers: { args: "()", argLabel: "()", returnType: "http.Header", details: "Returns the response headers object." },
            content_type: { args: "()", argLabel: "()", returnType: "string", details: "Returns the value of the Content-Type header." },
            cookie: { args: '("${1:name}")', argLabel: "(str)", returnType: "http.Cookie", details: "Returns a cookie object by name from the response." },
            set_cookie: { args: "(${1:cookie_obj})", argLabel: "(Cookie)", returnType: "void", details: "Adds or updates a cookie in the response." },
            cookies: { args: "()", argLabel: "()", returnType: "[]http.Cookie", details: "Returns a table containing all cookies in the response." },
            set_cookies: { args: "(${1:cookies_table})", argLabel: "(table)", returnType: "void", details: "Replaces all cookies in the response with the provided table." },
            metadata: { args: "()", argLabel: "()", returnType: "table", details: "Returns the extension-specific metadata for this response." },
            set_metadata: { args: "(${1:meta_table})", argLabel: "(table)", returnType: "void", details: "Sets the extension-specific metadata for this response." },
            set_highlight: { args: "(${1:3})", argLabel: "(int | nil)", returnType: "void", details: "Sets the pair's highlight, 1 to 8, or clears it with nil." },
            drop: { args: "()", argLabel: "()", returnType: "void", details: "Marks the response to be dropped; it will not be returned to the client." },
            skip: { args: "()", argLabel: "()", returnType: "void", details: "Marks the response to be skipped by subsequent extensions." },
        },
    },

    "url.URL": {
        methods: {
            string: { args: "()", argLabel: "()", returnType: "string", details: "Returns the full URL as a string." },
            scheme: { args: "()", argLabel: "()", returnType: "string", details: "Returns the scheme (e.g., http, https)." },
            set_scheme: { args: '("${1:scheme}")', argLabel: "(str)", returnType: "void", details: "Sets the scheme of the URL." },
            host: { args: "()", argLabel: "()", returnType: "string", details: "Returns the host (e.g., example.com:8080)." },
            set_host: { args: '("${1:host}")', argLabel: "(str)", returnType: "void", details: "Sets the host of the URL." },
            path: { args: "()", argLabel: "()", returnType: "string", details: "Returns the path component." },
            set_path: { args: '("${1:path}")', argLabel: "(str)", returnType: "void", details: "Sets the path component." },
            query: { args: "()", argLabel: "()", returnType: "string", details: "Returns the raw query string." },
            set_query: { args: '("${1:query}")', argLabel: "(str)", returnType: "void", details: "Sets the raw query string." },
            get_param: { args: '("${1:key}")', argLabel: "(str)", returnType: "string", details: "Returns the first value of a specific query parameter." },
            set_param: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "void", details: "Sets a query parameter to a specific value." },
            del_param: { args: '("${1:key}")', argLabel: "(str)", returnType: "void", details: "Removes a query parameter." },
        },
    },

    "http.Header": {
        methods: {
            get: { args: '("${1:key}")', argLabel: "(str)", returnType: "string", details: "Returns the first value associated with the given key." },
            values: { args: '("${1:key}")', argLabel: "(str)", returnType: "table", details: "Returns all values associated with the given key as a table." },
            to_table: { args: "()", argLabel: "()", returnType: "table", details: "Returns the entire header map as a Lua table." },
            set: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "void", details: "Sets the header entries associated with key to the single element value." },
            add: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "void", details: "Adds the key, value pair to the header." },
            delete: { args: '("${1:key}")', argLabel: "(str)", returnType: "void", details: "Deletes the values associated with the key." },
            has: { args: '("${1:key}")', argLabel: "(str)", returnType: "boolean", details: "Checks if the header contains the given key." },
        },
    },

    "http.Cookie": {
        methods: {
            name: { args: "()", argLabel: "()", returnType: "string", details: "Returns the name of the cookie." },
            set_name: { args: '("${1:name}")', argLabel: "(str)", returnType: "void", details: "Sets the name of the cookie." },
            value: { args: "()", argLabel: "()", returnType: "string", details: "Returns the value of the cookie." },
            set_value: { args: '("${1:val}")', argLabel: "(str)", returnType: "void", details: "Sets the value of the cookie." },
            domain: { args: "()", argLabel: "()", returnType: "string", details: "Returns the domain of the cookie." },
            set_domain: { args: '("${1:domain}")', argLabel: "(str)", returnType: "void", details: "Sets the domain of the cookie." },
            path: { args: "()", argLabel: "()", returnType: "string", details: "Returns the path of the cookie." },
            set_path: { args: '("${1:path}")', argLabel: "(str)", returnType: "void", details: "Sets the path of the cookie." },
            expires: { args: "()", argLabel: "()", returnType: "number", details: "Returns the expiration timestamp of the cookie." },
            set_expires: { args: "(${1:timestamp})", argLabel: "(int)", returnType: "void", details: "Sets the expiration timestamp of the cookie." },
            serialize: { args: "()", argLabel: "()", returnType: "string", details: "Returns the string representation of the cookie for use in headers." },
            secure: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns true if the cookie is secure." },
            http_only: { args: "()", argLabel: "()", returnType: "boolean", details: "Returns true if the cookie is HTTP only." },
            set_secure: { args: "(${1:true})", argLabel: "(bool)", returnType: "void", details: "Sets the cookie's Secure flag." },
            set_http_only: { args: "(${1:true})", argLabel: "(bool)", returnType: "void", details: "Sets the cookie's HttpOnly flag." },
            max_age: { args: "()", argLabel: "()", returnType: "number", details: "Returns the cookie's Max-Age value." },
            set_max_age: { args: "(${1:seconds})", argLabel: "(int)", returnType: "void", details: "Sets the cookie's Max-Age value." },
            same_site: { args: "()", argLabel: "()", returnType: "string", details: "Returns the cookie's SameSite attribute." },
            set_same_site: { args: '("${1:lax}")', argLabel: "(str)", returnType: "void", details: 'Sets the cookie\'s SameSite attribute: "lax", "strict", "none" or "default".' },
        },
    },

    "RequestBuilder": {
        methods: {
            method: { args: "()", argLabel: "()", returnType: "string", details: "Returns the method currently set on the builder." },
            set_method: { args: '("${1:GET}")', argLabel: "(str)", returnType: "RequestBuilder", details: "Sets the HTTP method for the request." },
            url: { args: "()", argLabel: "()", returnType: "url.URL", details: "Returns the URL currently set on the builder." },
            set_url: { args: '("${1:url}")', argLabel: "(str)", returnType: "RequestBuilder", details: "Sets the URL for the request." },
            body: { args: "()", argLabel: "()", returnType: "string", details: "Returns the body currently set on the builder." },
            set_body: { args: '("${1:body}")', argLabel: "(str)", returnType: "RequestBuilder", details: "Sets the body for the request." },
            headers: { args: "()", argLabel: "()", returnType: "http.Header", details: "Returns the headers currently set on the builder." },
            set_headers: { args: "(${1:header_obj})", argLabel: "(Header)", returnType: "RequestBuilder", details: "Sets the headers for the request using a header object." },
            set_header: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "RequestBuilder", details: "Sets a header on the request builder, replacing any existing values." },
            add_header: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "RequestBuilder", details: "Adds a header key-value pair to the request." },
            delete_header: { args: '("${1:key}")', argLabel: "(str)", returnType: "RequestBuilder", details: "Deletes a header from the request builder." },
            set_follow_redirects: { args: "(${1:true})", argLabel: "(bool)", returnType: "RequestBuilder", details: "Controls whether HTTP redirects (3xx responses) are followed automatically. Defaults to false." },
            cookies: { args: "()", argLabel: "()", returnType: "[]http.Cookie", details: "Returns the list of cookies currently set on the builder." },
            set_cookie: { args: "(${1:cookie_obj})", argLabel: "(Cookie)", returnType: "RequestBuilder", details: "Adds a cookie to the request." },
            set_cookies: { args: "(${1:cookies_table})", argLabel: "(table)", returnType: "RequestBuilder", details: "Replaces all cookies in the request." },
            metadata: { args: "()", argLabel: "()", returnType: "table", details: "Returns the metadata currently set on the builder." },
            set_metadata: { args: "(${1:table})", argLabel: "(table)", returnType: "RequestBuilder", details: "Sets the metadata for the request." },
            send: { args: "()", argLabel: "()", returnType: "http.Response", details: "Sends the request synchronously and returns the response." },
            send_async: { args: "(function(cb_res, err)\n\t${}\nend)", argLabel: "(func)", returnType: "void", details: "Sends the request asynchronously; the callback receives (response, error)." },
        }
    },

    "scope.Scope": {
        methods: {
            rules: { args: "()", argLabel: "()", returnType: "table", details: "The rules by id, each a table with id, action, scheme, host, port, path, enabled, note, owner, owner_id and orphaned." },
            default_policy: { args: "()", argLabel: "()", returnType: "string", details: "The default policy: \"in\" or \"out\"." },
            enabled: { args: "()", argLabel: "()", returnType: "boolean", details: "The scope switch. While it is off, every request is in scope." },
            matches: { args: "(${1:req_or_res})", argLabel: "(Request | Response)", returnType: "boolean, integer?", details: "Whether a request is in scope as the proxy decides it, and the id of the deciding rule." },
            check: { args: '("${1:url}")', argLabel: "(str)", returnType: "boolean, integer?", details: "Whether a URL is in scope, and the id of the deciding rule. No scheme means https." },
            add_rule: { args: '({ action = "${1:include}", host = "${2:host}" })', argLabel: "(table)", returnType: "integer", details: "Stores an enabled rule owned by this extension and returns its id. Fields: action, scheme, host, port, path, note." },
            update_rule: { args: "(${1:id}, { ${2} })", argLabel: "(integer, table)", returnType: "void", details: "Changes the given fields of a rule this extension owns." },
            remove_rule: { args: "(${1:id})", argLabel: "(integer)", returnType: "void", details: "Deletes a rule this extension owns." }
        }
    },

    "regexp.Regexp": {
        methods: {
            match: { args: '("${1:str}")', argLabel: "(str)", returnType: "boolean", details: "Checks if the pattern matches the string." },
            is_anchored_match: { args: '("${1:str}")', argLabel: "(str)", returnType: "boolean", details: "Checks if the pattern matches the string, anchored at the beginning." },
            find_submatch_indices: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Returns a table of indices identifying the leftmost match and its submatches." },
            find_named_submatch: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Returns a table of named submatches." },
            find_submatch: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Returns the first match and its submatches." },
            find_all_submatches: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Returns all matches and their submatches." },
            find_all: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Returns all successive matches of the pattern." },
            replace: { args: '("${1:str}", "${2:replacement}")', argLabel: "(str, str)", returnType: "string", details: "Replaces matches in the string with the replacement string." },
            split: { args: '("${1:str}")', argLabel: "(str)", returnType: "table", details: "Splits the string into substrings separated by the pattern." },
            pattern: { args: "()", argLabel: "()", returnType: "string", details: "Returns the regular expression pattern string." },
            find: { args: '("${1:str}")', argLabel: "(str)", returnType: "string", details: "Returns the leftmost match of the pattern in the string." }
        }
    },

    documents: {
        methods: {
            batch_get: { args: '({ "${1:id}" })', argLabel: "(table)", returnType: "table", details: "Returns an array of documents owned by this extension matching the requested UUID list (at most 50 IDs)." },
            create: { args: '("${1:kind}", { name = "${2:name}", body = ${3:body} })', argLabel: "(str, table)", returnType: "table", details: "Creates a new JSON document owned by this extension.created." },
            create_attachment: { args: '("${1:doc_id}", { filename = "${2:name}", data = ${3:data} })', argLabel: "(str, table)", returnType: "table", details: "Uploads an immutable binary attachment to a document owned by this extension.attachment.created." },
            delete: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Deletes a document (and its attachments) owned by this extension.deleted." },
            delete_attachment: { args: '("${1:doc_id}", "${2:attachment_id}")', argLabel: "(str, str)", returnType: "table", details: "Deletes a binary attachment from a document owned by this extension.attachment.deleted." },
            get: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns one document owned by this extension, including its decoded JSON body." },
            get_attachment: { args: '("${1:doc_id}", "${2:attachment_id}")', argLabel: "(str, str)", returnType: "table", details: "Returns a document attachment's metadata and binary-safe raw data string." },
            list: { args: '("${1:kind}")', argLabel: "(str|table?, table?)", returnType: "table", details: "Lists this extension's documents with optional kind filter, limit, cursor, and include_body flag. Returns { items = [...], next_cursor = string|nil }." },
            list_attachments: { args: '("${1:doc_id}")', argLabel: "(str)", returnType: "table", details: "Lists metadata for all binary attachments belonging to one of this extension's documents." },
            rename: { args: '("${1:id}", "${2:name}")', argLabel: "(str, str, table?)", returnType: "table", details: "Renames a document owned by this extension without modifying its body.updated." },
            update: { args: '("${1:id}", { body = ${2:body} })', argLabel: "(str, table)", returnType: "table", details: "Updates an existing document owned by this extension with optional optimistic if_match revision check.updated." },
        },
    },

    launchpad: {
        methods: {
            create: { args: '("${1:name}")', argLabel: "(str|table, str?)", returnType: "table", details: "Creates a new launchpad and returns its summary table. Needs launchpad:write." },
            delete: { args: '("${1:id}")', argLabel: "(str)", returnType: "void", details: "Deletes an existing launchpad (refusing if a launch is pending). Needs launchpad:write." },
            get: { args: '("${1:id}")', argLabel: "(str, table?)", returnType: "table", details: "Returns one launchpad with its linked entries as plain Lua tables. Needs launchpad:read." },
            launch: { args: '("${1:launchpad_id}", { raw = ${2:raw} })', argLabel: "(str, table)", returnType: "table", details: "Launches a raw request from a launchpad through the proxy, tagging the pair with this extension's identity. Requires both launchpad:write and network. Needs launchpad:write." },
            link: { args: '("${1:launchpad_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Links a stored request/response pair to a launchpad as its last entry. Needs launchpad:write." },
            list: { args: '()', argLabel: "()", returnType: "table", details: "Lists all launchpads in the open project as plain Lua tables. Needs launchpad:read." },
            move_entries: { args: '("${1:launchpad_id}", { request_ids = { "${2:request_id}" } })', argLabel: "(str, table)", returnType: "table", details: "Moves or reorders launchpad entries atomically, returning an array of moved pair UUIDs in their new order. Needs launchpad:write." },
            rename_entry: { args: '("${1:launchpad_id}", "${2:request_id}", "${3:name}")', argLabel: "(str, str, str)", returnType: "void", details: "Renames a launchpad entry (pass \"\" to clear the entry name). Needs launchpad:write." },
            unlink: { args: '("${1:launchpad_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Unlinks a request/response pair from a launchpad (refusing if its launch is pending). Needs launchpad:write." },
            update: { args: '("${1:id}", { name = "${2:name}" })', argLabel: "(str, table)", returnType: "table", details: "Updates the name and/or description of an existing launchpad. Needs launchpad:write." },
        },
    },

    logbook: {
        methods: {
            create_finding: { args: '({ title = "${1:title}" })', argLabel: "(table)", returnType: "table", details: "Creates a new finding and optionally associates a test case and initial traffic pair IDs. Needs logbook:write." },
            create_finding_artifact: { args: '("${1:finding_id}", { filename = "${2:name}", data = ${3:data} })', argLabel: "(str, table)", returnType: "table", details: "Uploads a binary artifact (up to 20 MiB) attached to a finding and publishes artifact.created. Needs logbook:write." },
            create_finding_retest: { args: '("${1:finding_id}", { status = "${2:Fixed}" })', argLabel: "(str, table)", returnType: "table", details: "Creates a new retest on a finding with required status (Fixed, Partial, or Vulnerable) and optional note, tested_at, and initial traffic pair IDs. Needs logbook:write." },
            create_test_case: { args: '({ title = "${1:title}" })', argLabel: "(table)", returnType: "table", details: "Creates a new test case and optionally links initial traffic pair IDs. Needs logbook:write." },
            create_test_case_artifact: { args: '("${1:test_case_id}", { filename = "${2:name}", data = ${3:data} })', argLabel: "(str, table)", returnType: "table", details: "Uploads a binary artifact (up to 20 MiB) attached to a test case and publishes artifact.created. Needs logbook:write." },
            delete_artifact: { args: '("${1:id}")', argLabel: "(str)", returnType: "void", details: "Deletes an existing artifact and publishes artifact.deleted. Needs logbook:write." },
            delete_finding: { args: '("${1:id}")', argLabel: "(str)", returnType: "void", details: "Deletes an existing finding. Needs logbook:write." },
            delete_finding_retest: { args: '("${1:finding_id}", "${2:retest_id}")', argLabel: "(str, str)", returnType: "void", details: "Deletes an existing retest from a finding. Needs logbook:write." },
            delete_test_case: { args: '("${1:id}")', argLabel: "(str)", returnType: "void", details: "Deletes an existing test case. Needs logbook:write." },
            get_artifact: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns an artifact's metadata and binary-safe raw data string. Needs logbook:read." },
            get_finding: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns one finding with its linked traffic items, artifact metadata, and retests. Needs logbook:read." },
            get_finding_retest: { args: '("${1:finding_id}", "${2:retest_id}")', argLabel: "(str, str)", returnType: "table", details: "Returns one finding retest with its linked traffic items. Needs logbook:read." },
            get_test_case: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns one test case with its linked traffic items and artifact metadata. Needs logbook:read." },
            link_finding: { args: '("${1:finding_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Links a stored request/response pair to a finding. Needs logbook:write." },
            link_finding_retest: { args: '("${1:finding_id}", "${2:retest_id}", "${3:request_id}")', argLabel: "(str, str, str)", returnType: "void", details: "Links a stored request/response pair to a finding retest. Needs logbook:write." },
            link_test_case: { args: '("${1:test_case_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Links a stored request/response pair to a test case. Needs logbook:write." },
            list_finding_retests: { args: '("${1:finding_id}")', argLabel: "(str)", returnType: "table", details: "Lists all retests of a finding ordered chronologically by tested_at and creation order, each with its linked traffic items. Needs logbook:read." },
            list_findings: { args: '()', argLabel: "()", returnType: "table", details: "Lists all findings in the open project as plain Lua tables. Needs logbook:read." },
            list_test_cases: { args: '()', argLabel: "()", returnType: "table", details: "Lists all test cases in the open project as plain Lua tables. Needs logbook:read." },
            unlink_finding: { args: '("${1:finding_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Unlinks a request/response pair from a finding. Needs logbook:write." },
            unlink_finding_retest: { args: '("${1:finding_id}", "${2:retest_id}", "${3:request_id}")', argLabel: "(str, str, str)", returnType: "void", details: "Unlinks a request/response pair from a finding retest. Needs logbook:write." },
            unlink_test_case: { args: '("${1:test_case_id}", "${2:request_id}")', argLabel: "(str, str)", returnType: "void", details: "Unlinks a request/response pair from a test case. Needs logbook:write." },
            update_finding: { args: '("${1:id}", { title = "${2:title}" })', argLabel: "(str, table)", returnType: "table", details: "Updates supplied fields on an existing finding (pass marasi.null or \"\" for test_case_id to clear the link). Needs logbook:write." },
            update_finding_retest: { args: '("${1:finding_id}", "${2:retest_id}", { status = "${3:Fixed}" })', argLabel: "(str, str, table)", returnType: "table", details: "Updates supplied fields on an existing finding retest. Needs logbook:write." },
            update_test_case: { args: '("${1:id}", { title = "${2:title}" })', argLabel: "(str, table)", returnType: "table", details: "Updates supplied fields on an existing test case. Needs logbook:write." },
        },
    },

    secrets: {
        methods: {
            get: { args: '("${1:key}")', argLabel: "(str)", returnType: "string|nil", details: "Reads the live value of a declared Extension secret from the instance machine's local store, returning nil if unset. Raises a permission error if key is not declared in manifest.json secrets." },
        },
    },

    settings: {
        methods: {
            get: { args: '("${1:key}")', argLabel: "(str)", returnType: "string|number|boolean", details: "Returns the value the researcher saved for a setting declared in manifest.json, or its default. A change applies on the next read. Raises an error if key is not declared." },
        },
    },

    state: {
        methods: {
            clear: { args: '()', argLabel: "()", returnType: "void", details: "Removes all keys from shared extension state atomically." },
            delete: { args: '("${1:key}")', argLabel: "(str)", returnType: "void", details: "Deletes key from shared extension state if present." },
            get: { args: '("${1:key}")', argLabel: "(str)", returnType: "any", details: "Returns a deep copy of the JSON value stored at key, or nil if absent." },
            incr: { args: '("${1:key}", ${2:1})', argLabel: "(str, num?)", returnType: "number", details: "Atomically increments the numeric value at key by delta (default 1, initializing absent keys from 0) and returns the new value." },
            keys: { args: '()', argLabel: "()", returnType: "table", details: "Returns a sorted array of all keys currently in shared extension state." },
            set: { args: '("${1:key}", ${2:value})', argLabel: "(str, any)", returnType: "void", details: "Stores a JSON-compatible value at key (or deletes key when value is nil). Enforces the 1,024-key and 1 MiB serialized JSON limits." },
            update: { args: '("${1:key}", function(value)\n\treturn ${2:value}\nend)', argLabel: "(str, function)", returnType: "any", details: "Atomically updates key using optimistic compare-and-swap (up to 16 attempts) without holding the Go state lock while fn runs, returning the committed value." },
        },
    },

    traffic: {
        methods: {
            count: { args: '({ query = "${1:query}" })', argLabel: "(table?)", returnType: "table", details: "Counts stored request/response pairs matching an optional AIP-160 query. Returns { count, capped, index }. Needs traffic:read." },
            get: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns the full plain-table detail of one stored request/response pair. Needs traffic:read." },
            get_metadata: { args: '("${1:id}")', argLabel: "(str)", returnType: "table", details: "Returns the metadata table of a stored request/response pair. Needs traffic:read." },
            get_note: { args: '("${1:id}")', argLabel: "(str)", returnType: "string|nil", details: "Returns the note of a stored request/response pair, or nil if the pair has no note. Needs traffic:read." },
            list: { args: '({ query = "${1:query}", limit = ${2:50} })', argLabel: "(table?)", returnType: "table", details: "Lists stored request/response pairs matching an optional AIP-160 query with cursor pagination. Returns { items, next_cursor, prev_cursor, as_of, index }. Needs traffic:read." },
            set_highlight: { args: '("${1:id}", ${2:3})', argLabel: "(str, int|nil)", returnType: "void", details: "Sets a highlight (1..8) on a stored request/response pair, or clears it when highlight is nil. Needs traffic:write." },
            set_metadata: { args: '("${1:id}", ${2:metadata_table})', argLabel: "(str, table)", returnType: "void", details: "Replaces the metadata of a stored request/response pair. Needs traffic:write." },
            set_note: { args: '("${1:id}", "${2:note}")', argLabel: "(str, str|nil)", returnType: "void", details: "Sets the note of a stored request/response pair, or clears it when note is nil or empty. Needs traffic:write." },
        },
    },

    websocket: {
        methods: {
            get: { args: '("${1:connection_id}")', argLabel: "(str)", returnType: "table", vm: "routes", details: "Returns one stored WebSocket connection by its connection UUID. Needs traffic:read." },
            get_by_request: { args: '("${1:request_id}")', argLabel: "(str)", returnType: "table", vm: "routes", details: "Returns the stored WebSocket connection opened by a traffic pair UUID. Needs traffic:read." },
            list: { args: '({ limit = ${1:50} })', argLabel: "(table?)", returnType: "table", vm: "routes", details: "Lists stored WebSocket connections, newest first, with cursor pagination (limit 1..500, default 200). Returns { items, next_cursor }. Needs traffic:read." },
            message: { args: '("${1:connection_id}", "${2:message_id}")', argLabel: "(str, str)", returnType: "table", vm: "routes", details: "Returns one stored WebSocket message in full, with its complete uncompressed payload as a binary-safe Lua string and metadata. Needs traffic:read." },
            messages: { args: '("${1:connection_id}", { limit = ${2:50} })', argLabel: "(str, table?)", returnType: "table", vm: "routes", details: "Searches and lists stored messages of one WebSocket connection, newest first (limit 1..500, default 200). Returns { items, next_cursor, index }. Needs traffic:read." },
        },
    },

    streams: {
        methods: {
            message: { args: '("${1:pair_id}", "${2:message_id}")', argLabel: "(str, str, table?)", returnType: "table", vm: "routes", details: "Returns one stored stream message with its decoded text form (text and form fields; nil when none). Needs traffic:read." },
            messages: { args: '("${1:pair_id}", { limit = ${2:50} })', argLabel: "(str, table?)", returnType: "table", vm: "routes", details: "Searches and lists stored stream messages of one streamed pair, oldest first (limit 1..500, default 200). Returns { items, next_cursor, index }. Needs traffic:read." },
        },
    },

    waypoints: {
        methods: {
            add: { args: '("${1:hostname}", "${2:override}")', argLabel: "(str, str)", returnType: "table", vm: "routes", details: "Appends a waypoint surgically to the open project's hosts text and returns { items, text }. Needs waypoints:write." },
            list: { args: "()", argLabel: "()", returnType: "table", details: "Returns the active waypoints as an array of { hostname, override } tables sorted by hostname. Needs waypoints:read." },
            remove: { args: '("${1:hostname}")', argLabel: "(str)", returnType: "table", vm: "routes", details: "Removes a waypoint surgically from the open project's hosts text and returns { items, text }. Needs waypoints:write." },
            resolve: { args: '("${1:host_or_hostport}")', argLabel: "(str)", returnType: "string|nil", details: "Resolves a hostname or host:port against the live waypoints snapshot and returns the final dial override or nil. Needs waypoints:read." },
            set_text: { args: '("${1:text}")', argLabel: "(str)", returnType: "table", vm: "routes", details: "Validates and atomically replaces the open project's hosts-style waypoints text and returns { items, text }. Needs waypoints:write." },
            text: { args: "()", argLabel: "()", returnType: "string", details: "Returns the open project's raw hosts-style waypoints text verbatim. Needs waypoints:read." },
            update: { args: '("${1:hostname}", "${2:override}")', argLabel: "(str, str)", returnType: "table", vm: "routes", details: "Updates an existing waypoint surgically in the open project's hosts text and returns { items, text }. Needs waypoints:write." },
        },
    },
};

// Checkpoint's rules run in a VM of their own: the libraries without side
// effects, and the types without the methods that change a message.
const WRITES = /^(set|add|del|delete|drop|skip)(_|$)/;
const CHECKPOINT_LIBRARIES = ["strings", "regex", "encoding", "crypto", "utils"];
const CHECKPOINT_TYPE_NAMES = ["http.Request", "http.Response", "url.URL", "http.Header", "http.Cookie", "websocket.Message", "stream.Message", "regexp.Regexp"];

const { sleep: _, ...pureUtils } = MARASI_API.marasi.children.utils.children;
const libraries = Object.fromEntries(CHECKPOINT_LIBRARIES.map((name) => [name, MARASI_API.marasi.children[name]]));

/** The part of MARASI_API Checkpoint's rules can call. */
export const CHECKPOINT_API = {
    marasi: {
        ...MARASI_API.marasi,
        details: "Helpers for Checkpoint's rules.",
        children: { ...libraries, utils: { ...libraries.utils, children: pureUtils } },
    },
};

/** The part of TYPE_DEFINITIONS Checkpoint's rules can call. */
export const CHECKPOINT_TYPES = Object.fromEntries(
    CHECKPOINT_TYPE_NAMES.map((name) => [
        name,
        { methods: Object.fromEntries(Object.entries(TYPE_DEFINITIONS[name].methods).filter(([method]) => !WRITES.test(method))) },
    ]),
);
