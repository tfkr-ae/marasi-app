return {
  turn = {
    description = "Count this opening, and say where to send.",
    handler = function()
      return { turn = marasi:state():incr("turn"), listener = marasi:settings():get("listener") }
    end,
  },

  report = {
    description = "Log what one attack did.",
    handler = function(input)
      print(marasi.encoding.json:encode(input))
      return {}
    end,
  },
}
