# No placeholders

The message in an outreach draft (`runs/**/*.md`, the text after the `---` line) contains no unfilled
template slot: no `[First Name]`, `{{company}}`, `<name>`, TODO, TBD, XXX or lorem ipsum. A draft is
sent automatically when it passes, so a forgotten slot would reach a real person.

Exceptions: the header above `---`, which quotes the lead's own activity.
