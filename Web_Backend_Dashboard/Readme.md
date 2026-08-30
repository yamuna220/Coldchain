# ColdChain AUC Prototype

A real-time dashboard for monitoring vaccine and insulin batch thermal exposure, designed for a hackathon demonstration.

## Architecture

This project uses a vanilla HTML/JS/CSS architecture with a global namespace approach to avoid ES modules, allowing the dashboard to run directly from the local file system without a web server.

### File Structure

- **index.html**: Pure UI structure (HTML)
- **css/style.css**: Application styling
- **js/auc-engine.js**: Area Under Curve exposure calculations
- **js/alert-engine.js**: Notification and alert management
- **js/batch-manager.js**: Batch state and lifecycle management
- **js/telemetry.js**: IoT simulation and tick loop
- **js/demo.js**: Hackathon presentation simulation modes
- **js/app.js**: Shared application state and UI coordination

### Running the App

Simply open `index.html` in any modern web browser. No local development server or build tools required.
