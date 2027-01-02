import { snippetCompletion } from "@codemirror/autocomplete";

// An extension's hooks are fields of the table hooks.lua returns.
export const EXTENSION_SNIPPETS = [
    snippetCompletion("request = function(request)\n\t${}\nend,", {
        label: "request", type: "function", info: "Called for each request before it is sent"
    }),
    snippetCompletion("response = function(response)\n\t${}\nend,", {
        label: "response", type: "function", info: "Called for each response before it reaches the client"
    }),
    snippetCompletion("ws_message = function(message)\n\t${}\nend,", {
        label: "ws_message", type: "function", info: "Called for each WebSocket message"
    }),
    snippetCompletion("stream_message = function(stream_msg)\n\t${}\nend,", {
        label: "stream_message", type: "function", info: "Called for each stream message, such as a gRPC message"
    }),
    snippetCompletion("on_load = function()\n\t${}\nend,", {
        label: "on_load", type: "function", info: "Optional routes.lua lifecycle hook called once when the rig starts or reloads"
    }),
];

export const CHECKPOINT_SNIPPETS = [
    snippetCompletion("function interceptRequest(request)\n\treturn ${1:false}\nend", {
        label: "interceptRequest", type: "function", info: "Return true to hold a request"
    }),
    snippetCompletion("function interceptResponse(response)\n\treturn ${1:false}\nend", {
        label: "interceptResponse", type: "function", info: "Return true to hold a response"
    }),
    snippetCompletion("function interceptWebSocketMessage(message)\n\treturn ${1:false}\nend", {
        label: "interceptWebSocketMessage", type: "function", info: "Return true to hold a WebSocket message"
    }),
    snippetCompletion("function interceptStreamMessage(stream_msg)\n\treturn ${1:false}\nend", {
        label: "interceptStreamMessage", type: "function", info: "Return true to hold a stream message"
    }),
];
