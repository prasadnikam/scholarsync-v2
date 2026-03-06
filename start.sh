#!/bin/bash

# Base directory for the project
BASE_DIR=$(pwd)

# Address the Python crash on macOS (Fork safety issues)
export OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES

echo "🚀 Starting ScholarSync V2 Services in separate terminal windows..."

# 1. Start Redis
osascript -e "tell application \"Terminal\" to do script \"cd '$BASE_DIR' && redis-server\""

# 2. Start Django Backend
osascript -e "tell application \"Terminal\" to do script \"cd '$BASE_DIR'/backend && source venv/bin/activate && python manage.py runserver 8001\""

# 3. Start Celery Worker
osascript -e "tell application \"Terminal\" to do script \"cd '$BASE_DIR'/backend && source venv/bin/activate && celery -A config worker -l info\""

# 4. Start React Frontend
osascript -e "tell application \"Terminal\" to do script \"cd '$BASE_DIR'/frontend && npm run dev\""

echo ""
echo "✅ All services are starting up in separate windows!"
echo "💡 To stop everything, run: ./stop.sh"
