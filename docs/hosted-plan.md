# Hosted plan

A loopback address does not prove that a request is local. A tunnel can forward public traffic to `127.0.0.1`, so a server bound to loopback can still receive requests from outside the machine.

Hosted mode needs an explicit setting that requires a verified login on every AI route. Binding to loopback is not that setting. Until the setting is on, an AI route must not treat a loopback bind as proof that the caller is local.
