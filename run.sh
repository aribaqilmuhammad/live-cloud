#!/bin/bash
cd /root/live-cloud-altare
unset YOUTUBE_STREAM_KEY ACCESS_TOKEN
while true; do
  node server.js >> live.log 2>&1
  sleep 2
done
