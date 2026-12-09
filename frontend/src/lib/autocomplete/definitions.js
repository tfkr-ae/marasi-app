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
            config: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "string",
                details: "Returns the path to the proxy's configuration directory."
            },
            scope: {
                type: "method",
                args: "()",
                argLabel: "()",
                returnType: "scope.Scope",
                details: "The open project's scope."
            },
            builder: {
                type: "method",
                args: "(${1:request})",
                argLabel: "(Request | nil)",
                returnType: "RequestBuilder",
                details: "Creates a new request builder, optionally using an existing request as a template."
            },

            settings: {
                type: "namespace",
                details: "Functions for managing persistent extension settings.",
                children: {
                    get: {
                        type: "method",
                        args: "()",
                        argLabel: "()",
                        returnType: "table",
                        details: "Returns the settings for the current extension."
                    },
                    set: {
                        type: "method",
                        args: "(${1:settings_table})",
                        argLabel: "(table)",
                        returnType: "void",
                        details: "Updates the settings for the current extension."
                    },
                },
            },
            repo: {
                type: "namespace",
                details: "Provides access to the traffic repository for querying request/response data.",
                children: {
                    get_summary: {
                        type: "method",
                        args: "()",
                        argLabel: "()",
                        returnType: "[]repo.Summary",
                        details: "Retrieves a summary of all request/response pairs in the repository."
                    },
                    get_details: {
                        type: "method",
                        args: '("${1:uuid}")',
                        argLabel: "(str)",
                        returnType: "repo.Details",
                        details: "Retrieves full details for a specific request/response pair."
                    },
                    get_metadata: {
                        type: "method",
                        args: '("${1:uuid}")',
                        argLabel: "(str)",
                        returnType: "table",
                        details: "Retrieves the metadata associated with a specific request/response pair."
                    },
                    set_metadata: {
                        type: "method",
                        args: '("${1:uuid}", ${2:metadata_table})',
                        argLabel: "(str, table)",
                        returnType: "void",
                        details: "Updates the metadata for a specific request/response pair."
                    },
                    get_note: {
                        type: "method",
                        args: '("${1:uuid}")',
                        argLabel: "(str)",
                        returnType: "string",
                        details: "Retrieves the note associated with a specific request/response pair."
                    },
                    set_note: {
                        type: "method",
                        args: '("${1:uuid}", "${2:note}")',
                        argLabel: "(str, str)",
                        returnType: "void",
                        details: "Updates the note for a specific request/response pair."
                    },
                    search_by_metadata: {
                        type: "method",
                        args: '("${1:path}", ${2:value})',
                        argLabel: "(str, any)",
                        returnType: "[]repo.Summary",
                        details: "Retrieves requests where the value at the specified JSON path matches the provided value."
                    },
                },
            },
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
            gui: {
                type: "namespace",
                details: "Functions for interacting with the frontend GUI.",
                children: {
                    render: {
                        type: "method",
                        args: '("${1:target}", \n\t${2:schema}\n)',
                        argLabel: "(str, table)",
                        returnType: "void",
                        details: "Emits a render event to the frontend with the target and schema."
                    },
                    update: {
                        type: "method",
                        args: '("${1:key}", ${2:value})',
                        argLabel: "(str, any)",
                        returnType: "void",
                        details: "Emits a state update event to the frontend."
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
            add_header: { args: '("${1:key}", "${2:val}")', argLabel: "(str, str)", returnType: "RequestBuilder", details: "Adds a header key-value pair to the request." },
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
            remove_rule: { args: "(${1:id})", argLabel: "(integer)", returnType: "void", details: "Deletes a rule this extension owns." },
            set_default: { args: '("${1:in}")', argLabel: "(str)", returnType: "void", details: "Sets the default policy to \"in\" or \"out\"." }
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

    "repo.Summary": {
        properties: {
            id: { type: "string", details: "The UUID of the request." },
            scheme: { type: "string", details: "The request scheme (http/https)." },
            method: { type: "string", details: "The HTTP method (GET, POST, etc)." },
            host: { type: "string", details: "The target host." },
            path: { type: "string", details: "The request path." },
            status: { type: "string", details: "The status string (e.g. '200 OK')." },
            status_code: { type: "number", details: "The numeric status code." },
            content_type: { type: "string", details: "The response content type." },
            length: { type: "string", details: "The content length." },
            metadata: { type: "table", details: "The metadata table." },
            requested_at: { type: "number", details: "Timestamp of the request." },
            responded_at: { type: "number", details: "Timestamp of the response." },
        }
    },

    "repo.Details": {
        properties: {
            request: { type: "repo.RequestData", details: "The detailed request object." },
            response: { type: "repo.ResponseData", details: "The detailed response object." },
            metadata: { type: "table", details: "Metadata associated with the pair." },
            note: { type: "string", details: "User notes associated with the pair." }
        }
    },

    "repo.RequestData": {
        properties: {
            id: { type: "string", details: "The UUID of the request." },
            scheme: { type: "string", details: "The request scheme." },
            method: { type: "string", details: "The HTTP method." },
            host: { type: "string", details: "The host header." },
            path: { type: "string", details: "The URL path." },
            raw: { type: "string", details: "The raw request body." },
            metadata: { type: "table", details: "Request-specific metadata." },
            requested_at: { type: "number", details: "Timestamp of the request." }
        }
    },

    "repo.ResponseData": {
        properties: {
            id: { type: "string", details: "The UUID of the response." },
            status: { type: "string", details: "The status line." },
            status_code: { type: "number", details: "The status code." },
            content_type: { type: "string", details: "The content type header." },
            length: { type: "string", details: "The content length." },
            raw: { type: "string", details: "The raw response body." },
            metadata: { type: "table", details: "Response-specific metadata." },
            responded_at: { type: "number", details: "Timestamp of the response." }
        }
    }
};
