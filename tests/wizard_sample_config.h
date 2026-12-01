#ifndef WIZARD_SAMPLE_CONFIG_H
#define WIZARD_SAMPLE_CONFIG_H

#include <stdint.h>

//  <<< Use Configuration Wizard in Context Menu >>>

/* The region has no end marker on purpose: it runs to the end of the file. */

/*==================== System ====================*/
/* <h>System
 * <i>系统时基与调试，改完只把改过的那一段写回原行
 */
/* <o>Systick frequency <1000-100000>
 * <i>单位 Hz，按原进制保存
 */
#define SYSTICK_HZ            1000U
/* <o>Main oscillator <1000000-80000000>
 */
#define MAIN_OSC_HZ           12000000U
/* <o>Data order <0=> Little endian <1=> Big endian>
 */
#define ENDIAN_SEL            1U
/* <q>Watchdog enabled */
#define WDT_EN                1U
/* <q>Sleep when idle */
#define SLEEP_ON_IDLE         1U
/* <o.0..15>Reload value <0x0000-0xFFFF>
 * <o.16..31>Prescaler <0x0000-0xFFFF>
 */
#define SYST_CTRL             0x000F0FFFU
// </h>

/*==================== Power ====================*/
/* <h>Power
 * <i>供电与唤醒源
 */
/* <o>Power mode <0=> Always on <1=> Sleep on idle <2=> Deep sleep <3=> Power down>
 */
#define PWR_MODE              3U
/* <o>Regulator <0=> Internal LDO <1=> External LDO <2=> Buck converter>
 */
#define VREG_SEL              2U
/* <o>Brown-out level <0-7>
 */
#define BOR_LEVEL             3U
/* <q>Retain RAM in deep sleep */
#define PWR_RAM_RET           1U
/* <q>Keep RTC running */
#define PWR_RTC_RUN           1U
/* <o.0..15>Wakeup pin mask <0x0000-0xFFFF>
 * <o.16..31>Wakeup port mask <0x0000-0xFFFF>
 */
#define PWR_CTRL              0x000300FFU
// </h>

/*==================== Clock tree ====================*/
/* <h>Clock tree
 * <i>PLL 与分频
 */
/* <o>Clock source <0=> Internal RC <1=> Main oscillator <2=> External clock>
 */
#define CLK_SRC               2U
/* <o>PLL multiplier <8=> x8 <12=> x12 <16=> x16 <20=> x20>
 */
#define PLL_MULT              20U
/* <o>AHB divider <1-16>
 */
#define AHB_DIV               1U
/* <o>APB divider <1-16>
 */
#define APB_DIV               2U
/* <q>Clock output on MCO */
#define CLK_OUT_EN            1U
/* <q>Spread spectrum */
#define SSC_EN                1U
/* <o.0..15>Feedback divider <0x0000-0xFFFF>
 * <o.16..31>Post divider <0x0000-0xFFFF>
 */
#define PLL_SET               0x006000C0U
// </h>

/*==================== UART0 ====================*/
/* <h>UART0
 * <i>串口 0：波特率与流控
 */
/* <o>Mode <0=> Disabled <1=> RX only <2=> TX only <3=> Full duplex>
 */
#define UART0_MODE            3U
/* <o>Baud rate <9600=> 9600 <19200=> 19200 <115200=> 115200 <921600=> 921600>
 */
#define UART0_BAUD            921600U
/* <o>RX FIFO trigger <1-64>
 */
#define UART0_FIFO            8U
/* <q>CTS flow control */
#define UART0_CTS_EN          1U
/* <q>RTS flow control */
#define UART0_RTS_EN          1U
/* <o.0..15>Oversampling <0x0000-0xFFFF>
 * <o.16..31>Stop bits and parity <0x0000-0xFFFF>
 */
#define UART0_CTRL            0x00100007U
// </h>

/*==================== UART1 ====================*/
/* <h>UART1
 */
/* <o>Mode <0=> Disabled <1=> RX only <2=> TX only <3=> Full duplex>
 */
#define UART1_MODE            3U
/* <o>Baud rate <9600=> 9600 <19200=> 19200 <115200=> 115200 <921600=> 921600>
 */
#define UART1_BAUD            921600U
/* <o>RX FIFO trigger <1-64>
 */
#define UART1_FIFO            8U
/* <q>CTS flow control */
#define UART1_CTS_EN          1U
/* <q>RTS flow control */
#define UART1_RTS_EN          1U
/* <o.0..15>Oversampling <0x0000-0xFFFF>
 * <o.16..31>Stop bits and parity <0x0000-0xFFFF>
 */
#define UART1_CTRL            0x00100007U
// </h>

/*==================== UART2 ====================*/
/* <h>UART2
 */
/* <o>Mode <0=> Disabled <1=> RX only <2=> TX only <3=> Full duplex>
 */
#define UART2_MODE            3U
/* <o>Baud rate <9600=> 9600 <19200=> 19200 <115200=> 115200 <921600=> 921600>
 */
#define UART2_BAUD            921600U
/* <o>RX FIFO trigger <1-64>
 */
#define UART2_FIFO            8U
/* <q>CTS flow control */
#define UART2_CTS_EN          1U
/* <q>RTS flow control */
#define UART2_RTS_EN          1U
/* <o.0..15>Oversampling <0x0000-0xFFFF>
 * <o.16..31>Stop bits and parity <0x0000-0xFFFF>
 */
#define UART2_CTRL            0x00100007U
// </h>

/*==================== UART3 ====================*/
/* <h>UART3
 */
/* <o>Mode <0=> Disabled <1=> RX only <2=> TX only <3=> Full duplex>
 */
#define UART3_MODE            3U
/* <o>Baud rate <9600=> 9600 <19200=> 19200 <115200=> 115200 <921600=> 921600>
 */
#define UART3_BAUD            921600U
/* <o>RX FIFO trigger <1-64>
 */
#define UART3_FIFO            8U
/* <q>CTS flow control */
#define UART3_CTS_EN          1U
/* <q>RTS flow control */
#define UART3_RTS_EN          1U
/* <o.0..15>Oversampling <0x0000-0xFFFF>
 * <o.16..31>Stop bits and parity <0x0000-0xFFFF>
 */
#define UART3_CTRL            0x00100007U
// </h>

/*==================== SPI0 ====================*/
/* <h>SPI0
 * <i>SPI：片选与时序
 */
/* <o>Mode <0=> Disabled <1=> Master <2=> Slave>
 */
#define SPI0_MODE             2U
/* <o>Clock <1000000=> 1 MHz <10000000=> 10 MHz <25000000=> 25 MHz>
 */
#define SPI0_RATE             25000000U
/* <o>Divider <1-255>
 */
#define SPI0_CLKDIV           4U
/* <q>DMA transfers */
#define SPI0_DMA_EN           1U
/* <q>Hardware CRC */
#define SPI0_CRC_EN           1U
/* <o.0..15>Timing A <0x0000-0xFFFF>
 * <o.16..31>Timing B <0x0000-0xFFFF>
 */
#define SPI0_CTRL             0x00020003U
// </h>

/*==================== SPI1 ====================*/
/* <h>SPI1
 * <i>SPI：片选与时序
 */
/* <o>Mode <0=> Disabled <1=> Master <2=> Slave>
 */
#define SPI1_MODE             2U
/* <o>Clock <1000000=> 1 MHz <10000000=> 10 MHz <25000000=> 25 MHz>
 */
#define SPI1_RATE             25000000U
/* <o>Divider <1-255>
 */
#define SPI1_CLKDIV           4U
/* <q>DMA transfers */
#define SPI1_DMA_EN           1U
/* <q>Hardware CRC */
#define SPI1_CRC_EN           1U
/* <o.0..15>Timing A <0x0000-0xFFFF>
 * <o.16..31>Timing B <0x0000-0xFFFF>
 */
#define SPI1_CTRL             0x00020003U
// </h>

/*==================== I2C0 ====================*/
/* <h>I2C0
 * <i>I2C：速率与时序
 */
/* <o>Mode <0=> Disabled <1=> Master <2=> Slave>
 */
#define I2C0_MODE             2U
/* <o>Bus speed <100000=> 100 kHz <400000=> 400 kHz <1000000=> 1 MHz>
 */
#define I2C0_RATE             1000000U
/* <o>Divider <1-255>
 */
#define I2C0_CLKDIV           4U
/* <q>DMA transfers */
#define I2C0_DMA_EN           1U
/* <q>PEC */
#define I2C0_CRC_EN           1U
/* <o.0..15>Timing A <0x0000-0xFFFF>
 * <o.16..31>Timing B <0x0000-0xFFFF>
 */
#define I2C0_CTRL             0x00020003U
// </h>

/*==================== I2C1 ====================*/
/* <h>I2C1
 * <i>I2C：速率与时序
 */
/* <o>Mode <0=> Disabled <1=> Master <2=> Slave>
 */
#define I2C1_MODE             2U
/* <o>Bus speed <100000=> 100 kHz <400000=> 400 kHz <1000000=> 1 MHz>
 */
#define I2C1_RATE             1000000U
/* <o>Divider <1-255>
 */
#define I2C1_CLKDIV           4U
/* <q>DMA transfers */
#define I2C1_DMA_EN           1U
/* <q>PEC */
#define I2C1_CRC_EN           1U
/* <o.0..15>Timing A <0x0000-0xFFFF>
 * <o.16..31>Timing B <0x0000-0xFFFF>
 */
#define I2C1_CTRL             0x00020003U
// </h>

/*==================== ADC ====================*/
/* <h>ADC
 * <i>采样与校准
 */
/* <o>Resolution <12=> 12 bit <10=> 10 bit <8=> 8 bit>
 */
#define ADC_RES               8U
/* <o>Channel count <1-16>
 */
#define ADC_CH                8U
/* <o>Sample time <3-260>
 */
#define ADC_TS                24U
/* <q>Power-on calibration */
#define ADC_CAL_EN            1U
/* <q>Sequencer mode */
#define ADC_SEQ_EN            1U
/* <o.0..15>Reference select <0x0000-0xFFFF>
 * <o.16..31>Trigger source <0x0000-0xFFFF>
 */
#define ADC_CTRL              0x00070001U
// </h>

/*==================== Timer ====================*/
/* <h>Timer
 * <i>定时器与 PWM
 */
/* <o>Mode <0=> Periodic <1=> One pulse <2=> Gated <3=> Counter>
 */
#define TMR_MODE              3U
/* <o>Period <1-65535>
 */
#define TMR_PERIOD            1000U
/* <o>Prescaler <1-65536>
 * <i>写入值就是寄存器里那段
 */
#define TMR_PRESC             100U
/* <q>Interrupt on match */
#define TMR_IRQ_EN            1U
/* <q>Dead-time insertion */
#define TMR_DEADTIME_EN       1U
/* <o.0..15>Channel enable mask <0x0000-0xFFFF>
 * <o.16..31>Break input mask <0x0000-0xFFFF>
 */
#define TMR_CTRL              0x000F000FU
// </h>

/*==================== DMA ====================*/
/* <h>DMA
 * <i>通道映射
 */
/* <o>Channel 0 request <0-63>
 */
#define DMA_CH0               1U
/* <o>Channel 1 request <0-63>
 */
#define DMA_CH1               2U
/* <o.0..15>Channel select <0x0000-0xFFFF>
 * <o.16..31>Priority <0x0000-0xFFFF>
 */
#define DMA_MAP               0x00110012U
/* <o.0..15>Burst length <0x0000-0xFFFF>
 * <o.16..31>Watermark <0x0000-0xFFFF>
 */
#define DMA_BURST             0x00040008U
// </h>

/*==================== Memory ====================*/
/* <h>Memory
 * <i>存储区配置
 */
/* <o>Heap size <0-1048576>
 */
#define RAM_HEAP              16384U
/* <o>Stack size <0-1048576>
 */
#define RAM_STACK             8192U
/* <o.0..15>Setup / hold <0x0000-0xFFFF>
 * <o.16..31>Write cycle <0x0000-0xFFFF>
 */
#define MEM_TIM0              0x00020002U
/* <o.0..15>Read cycle <0x0000-0xFFFF>
 * <o.16..31>Turnaround <0x0000-0xFFFF>
 */
#define MEM_TIM1              0x00030001U
// </h>

/*==================== Peripherals ====================*/
/* <h>Peripherals
 * <i>外设时钟使能：同一个字里的 24 个位
 */
/* <q.0>ADC
 * <q.1>DAC
 * <q.2>UART
 * <q.3>SPI
 * <q.4>I2C
 * <q.5>CAN
 * <q.6>USB
 * <q.7>SDIO
 * <q.8>RTC
 * <q.9>TIMER
 * <q.10>PWM
 * <q.11>DMA0
 * <q.12>DMA1
 * <q.13>GPIO
 * <q.14>CRC
 * <q.15>TRNG
 * <q.16>HASH
 * <q.17>SPI_FLASH
 * <q.18>ETHERNET
 * <q.19>CAN2
 * <q.20>I2S
 * <q.21>QSPI
 * <q.22>SPDIF
 * <q.23>FMC
 */
#define PERIPH_CLK_EN         0x00CF00CFU
// </h>

/*==================== Debug ====================*/
/* <h>Debug
 * <i>调试口与断言
 */
/* <o>Debug port <0=> Disabled <1=> SWD <2=> JTAG>
 */
#define DBG_PORT              2U
/* <o>Log level <0=> Off <1=> Error <2=> Warning <3=> Info <4=> Trace>
 */
#define LOG_LEVEL             4U
/* <o>Log buffer <0-65536>
 */
#define LOG_BUF               4096U
/* <q>Semihosting */
#define DBG_SEMIHOST          1U
/* <q>Assertions enabled */
#define ASSERT_EN             1U
/* <o.0..15>Trace width <0x0000-0xFFFF>
 * <o.16..31>Trace prescaler <0x0000-0xFFFF>
 */
#define DBG_CTRL              0x00010002U
// </h>

#endif /* WIZARD_SAMPLE_CONFIG_H */
