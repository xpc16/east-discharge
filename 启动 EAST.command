#!/bin/zsh
# 无需后台服务，直接用默认浏览器打开本地文件。
set -eu
cd "${0:A:h}"
exec /usr/bin/open "$PWD/index.html"
