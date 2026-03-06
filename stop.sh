#!/bin/bash

echo "🛑 Stopping ScholarSync V2 Services..."

# 1. Kill the main processes that start.sh spun up
echo "→ Killing background processes..."
pkill -f "redis-server"
pkill -f "manage.py runserver"
pkill -f "celery -A config worker"
pkill -f "vite"

echo ""
echo "✅ All local ScholarSync processes have been stopped!"
