return {
  turn = {
    description = "Count this opening, and say where to send and what came of the attacks so far.",
    handler = function()
      local state = marasi:state()
      local results = {}
      for _, key in ipairs(state:keys()) do
        if marasi.strings:has_prefix(key, "result ") then
          results[marasi.strings:trim_prefix(key, "result ")] = state:get(key)
        end
      end
      return { turn = state:incr("turn"), listener = marasi:settings():get("listener"), results = results }
    end,
  },

  turn_settings = {
    description = "Say what is saved of the settings.",
    readonly = true,
    handler = function()
      return { listener = marasi:settings():get("listener") }
    end,
  },

  send = {
    description = "Send a request, which needs the network permission this extension doesn't ask for.",
    handler = function(input)
      local request = marasi:request_builder()
      request:set_method("GET")
      request:set_url(input.url)
      local answer, err = request:send()
      if err then
        marasi:error("not_sent", err)
      end
      return { status = answer:status_code() }
    end,
  },

  report = {
    description = "Log what one attack did.",
    handler = function(input)
      if input.leaving then
        marasi:state():set("result " .. input.attack, { left = true })
      elseif input.got then
        marasi:state():set("result " .. input.attack, { got = input.got })
      end
      print(marasi.encoding.json:encode(input))
      return {}
    end,
  },
}
