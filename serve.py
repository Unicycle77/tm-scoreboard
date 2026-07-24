#!/usr/bin/env python3
"""
Local static file server that disables caching entirely, so browsers
(mobile Safari in particular has been observed caching plain HTTP
responses more aggressively than desktop browsers, including the HTML
pages themselves, not just the versioned JS/CSS they reference) always
fetch the latest files during development/testing.
"""

import http.server
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
	def end_headers(self):
		self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
		self.send_header("Pragma", "no-cache")
		self.send_header("Expires", "0")
		super().end_headers()


if __name__ == "__main__":
	port = int(sys.argv[1]) if len(sys.argv) > 1 else 8420
	http.server.test(HandlerClass=NoCacheHandler, port=port)
