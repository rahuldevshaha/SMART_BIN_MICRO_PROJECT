#include <WiFi.h>
#include <HTTPClient.h>

#define TRIG_PIN 5
#define ECHO_PIN 18
#define BIN_HEIGHT 40.0

const char* ssid = "Wokwi-GUEST";
const char* password = "";

const char* serverURL =
  "https://micro-test-cihr.onrender.com/api/readings";

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\\nWiFi Connected!");
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);

  if (duration == 0) {
    Serial.println("Sensor timeout: no echo received.");
    delay(1000);
    return;
  }

  float distance = duration * 0.034 / 2.0;
  float fillLevel = ((BIN_HEIGHT - distance) / BIN_HEIGHT) * 100.0;
  fillLevel = constrain(fillLevel, 0.0, 100.0);

  Serial.print("Distance: ");
  Serial.print(distance);
  Serial.print(" cm | Fill Level: ");
  Serial.print(fillLevel);
  Serial.println("%");

  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(serverURL);
    http.addHeader("Content-Type", "application/json");

    String jsonData = "{";
    jsonData += "\\"binId\\":\\"BIN-01\\",";
    jsonData += "\\"distanceCm\\":" + String(distance, 2) + ",";
    jsonData += "\\"fillLevel\\":" + String(fillLevel, 2);
    jsonData += "}";

    int httpResponseCode = http.POST(jsonData);
    Serial.print("HTTP Response: ");
    Serial.println(httpResponseCode);
    Serial.println(http.getString());
    http.end();
  } else {
    Serial.println("WiFi disconnected. Data not sent.");
  }

  delay(1000);
}
