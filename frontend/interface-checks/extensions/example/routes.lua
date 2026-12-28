return {
  add_note = {
    description = "Save a note, and tell the interface.",
    handler = function(input)
      local note = marasi:documents():create("note", { name = input.text, body = { text = input.text } })
      marasi:emit("note_added", { id = note.id, text = input.text })
      return { id = note.id }
    end,
  },

  notes = {
    description = "List the saved notes.",
    readonly = true,
    handler = function()
      local names = {}
      for _, note in ipairs(marasi:documents():list("note").items) do
        names[#names + 1] = note.name
      end
      return { names = names }
    end,
  },

  refuse = {
    description = "Refuse, with a code of its own.",
    handler = function()
      marasi:error("no_reason", "This always refuses")
    end,
  },
}
