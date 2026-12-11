import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '@tunako-poc/server';
import { type ChannelDto, ChatService } from './chat.service';
import type { MessageDto } from './messages';

@Controller()
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('channels')
  channels(@CurrentUser() user: AuthUser): Promise<ChannelDto[]> {
    return this.chat.listChannels(user);
  }

  @Get('channels/:id/messages')
  messages(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<MessageDto[]> {
    return this.chat.listMessages(user, id);
  }

  @Post('channels/:id/messages')
  @HttpCode(201)
  post(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { text?: unknown } | undefined,
  ): Promise<MessageDto> {
    return this.chat.postMessage(user, id, body?.text);
  }

  @Get('messages/:id')
  message(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<MessageDto> {
    return this.chat.getMessage(user, id);
  }
}
