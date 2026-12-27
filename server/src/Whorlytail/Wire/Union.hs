{-# LANGUAGE OverloadedStrings #-}

-- | Unions told apart by their @command@ tag, kept as tables so that an envelope
-- can put its own fields beside every branch. Adding them around the finished
-- union would export @allOf@, which cannot be sealed.
module Whorlytail.Wire.Union
  ( CommandUnion (..),
    commandUnionCodec,
    beside,
  )
where

import Autodocodec
  ( Discriminator,
    JSONObjectCodec,
    ObjectCodec,
    discriminatedUnionCodec,
    lmapCodec,
    (.=),
  )
import Data.HashMap.Strict (HashMap)
import Data.Text (Text)
import Data.Void (Void, absurd)

data CommandUnion command = CommandUnion
  { commandEncoder :: command -> (Discriminator, ObjectCodec command ()),
    commandDecoders :: HashMap Discriminator (Text, ObjectCodec Void command)
  }

commandUnionCodec :: CommandUnion command -> JSONObjectCodec command
commandUnionCodec union =
  discriminatedUnionCodec "command" (commandEncoder union) (commandDecoders union)

beside :: CommandUnion command -> JSONObjectCodec envelope -> CommandUnion (command, envelope)
beside union envelopeFields =
  CommandUnion
    { commandEncoder = \(command, _) ->
        let (tag, commandFields) = commandEncoder union command
         in (tag, () <$ ((,) <$> commandFields .= fst <*> envelopeFields .= snd)),
      commandDecoders = fmap (fmap withEnvelope) (commandDecoders union)
    }
  where
    withEnvelope commandFields = (,) <$> commandFields <*> lmapCodec absurd envelopeFields
