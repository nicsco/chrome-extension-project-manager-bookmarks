# print_files_to_output.py

import os

# Configuration
root_folder = "/mnt/chromeos/MyFiles/Downloads/Chrome/chrome-extension-project-manager-bookmarks-main/src/"
file_list = [
    "manifest.json",
    "background.js",
    "panel.html",
    "panel.js",
    "style.css"
]
output_file = "/mnt/chromeos/MyFiles/Downloads/Chrome/chrome-extension-project-manager-bookmarks-main/restart_ai.txt"

# Start writing output
with open(output_file, "w") as out:
    # Multi-line intro
    out.write("""
Hi! I am creating a Chrome Extension called "Bookmarks Projects Manager" (or "BookmarksPM"). The goal is to handle all the links from projects using the bookmarks hierarchy.

More in detail:
- I will have a folder in the bookmarks called "MyBookmarks".
- Inside, I will have a folder for each project.
- Each project folder has one or more "resources" folders.
- Bookmarks are saved in the resources folders.

When clicking on the extension icon, the Chrome Side Panel will open. It will have two vertical panes: on the left, there will be a list of all the projects. When clicking on a project, the right pane will display the details of the project, which are the bookmarks grouped by resources.

The interface in the panel allows the user to manage the projects (i.e. add a new project) and do some more stuff.

If everything is clear, I can share the content of the extension files with you so you can help me finalise it.



------- ------- ------- ------- ------- -------
------- ------- ------- ------- ------- -------

""")
    # Loop through and write content of each file
    for filename in file_list:
        file_path = os.path.join(root_folder, filename)
        out.write(f"\nFile `{filename}`:\n\n```\n")
        try:
            with open(file_path, "r") as f:
                content = f.read()
                out.write(content + "\n")
                out.write("```\n\n\n")
        except FileNotFoundError:
            out.write(f"⚠️  File '{file_path}' not found.\n")
        except Exception as e:
            out.write(f"⚠️  Error reading '{file_path}': {e}\n")

    out.write("""


I am not sharing the fonts and icons, as they are trivial.

As you can see from the analysis, when creating a new project or resource group, default names are automatically assigned without any prompt for user input. This behaviour is intended. Additionally, I do not wish to add any loading spinners, as the operations are quick enough that they do not require them. I won't need to search for projects, filter projects, or resize the panels.

""")


print(f"✅ Done! Output written to '{output_file}'")





