-- What the interface can ask of Lua, with marasi.call("hosts").
-- `marasi extension api` lists what Lua can do.
return {
  hosts = {
    description = "Count the newest 500 requests by host.",
    readonly = true,
    handler = function()
      local counts = {}
      for _, pair in ipairs(marasi:traffic():list({ limit = 500 }).items) do
        counts[pair.host] = (counts[pair.host] or 0) + 1
      end
      local hosts = {}
      for host, count in pairs(counts) do
        hosts[#hosts + 1] = { host = host, count = count }
      end
      table.sort(hosts, function(a, b) return a.count > b.count end)
      return { hosts = hosts }
    end,
  },
}
