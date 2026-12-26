use scripting additions

on run argv
  set startFolder to (POSIX file (item 1 of argv)) as alias
  set promptText to item 2 of argv
  try
    set chosenFolder to choose folder with prompt promptText default location startFolder
    return POSIX path of chosenFolder
  on error number -128
    return ""
  end try
end run
