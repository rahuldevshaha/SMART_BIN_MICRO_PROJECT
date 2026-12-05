SMART WASTE BIN MONITORING - ESP32 CODE

Files:
- sketch.ino: ESP32 + HC-SR04 code; posts readings to Render backend.

WOKWI WIRING:
- HC-SR04 VCC -> ESP32 5V
- HC-SR04 GND -> ESP32 GND
- HC-SR04 TRIG -> ESP32 GPIO 5
- HC-SR04 ECHO -> ESP32 GPIO 18

BACKEND POST URL:
https://micro-test-cihr.onrender.com/api/readings

WOKWI:
1. Open an ESP32 project at https://wokwi.com/
2. Paste sketch.ino into the editor.
3. Connect the sensor as listed above.
4. Start simulation and view Serial Monitor.
Wi-Fi: Wokwi-GUEST, no password.

REAL HARDWARE SAFETY:
HC-SR04 ECHO outputs 5V, but ESP32 GPIO is 3.3V tolerant.
Use a voltage divider or logic-level shifter on ECHO before connecting
to GPIO 18 on a physical ESP32.
