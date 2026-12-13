#include "LogSerial.h"

/* 指向核心提供的硬件串口（ESP8266 上 Serial 即 Serial0 / UART0）。
   这里只保存指针，真正的读写都在运行时发生，不受静态初始化顺序影响。 */
LogSerial logSerial(&Serial);
