#ifndef LogSerial_h
#define LogSerial_h

#include <Arduino.h>
#include "LogBuffer.h"

/*
  带日志缓冲的串口代理。

  用法：把程序里所有的 `Serial.xxx` 换成 `logSerial.xxx`，
  输出行为与原来完全一致（仍然写到硬件串口），
  同时每一行会被额外写入 logBuffer，可以在浏览器后台查看。

  注意：不能用 `#define Serial logSerial` 的方式做，
  因为 ESP8266 core 里 `Serial` 本身就是宏（指向 Serial0），会触发宏重定义。
*/

class LogSerial : public Stream {
  public:
    LogSerial(HardwareSerial* h) : hs(h) {}

    void begin(unsigned long baud, int config = SERIAL_8N1, int rxPin = -1, int txPin = -1) {
      hs->begin(baud, config, rxPin, txPin);
    }

    int available() { return hs->available(); }
    int read() { return hs->read(); }
    int peek() { return hs->peek(); }
    void flush() { hs->flush(); }
    void setTimeout(unsigned long t) { hs->setTimeout(t); }

    size_t write(uint8_t c) {
      hs->write(c);
      if (c == '\n') {
        lineBuf[lineLen] = '\0';
        logBuffer.addLine(lineBuf);
        lineLen = 0;
      } else if (c != '\r') {
        if (lineLen < LOG_LINE_MAX) lineBuf[lineLen++] = (char)c;
      }
      return 1;
    }

  private:
    HardwareSerial* hs;
    char lineBuf[LOG_LINE_MAX + 4];
    int  lineLen = 0;
};

/* 全局串口代理（整个程序共用一份） */
extern LogSerial logSerial;

#endif
